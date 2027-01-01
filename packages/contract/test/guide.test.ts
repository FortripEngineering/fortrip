import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { z } from "zod";

import {
  COMMAND_GROUPS,
  COMMANDS,
  commandInvocation,
  GLOBAL_FLAGS,
} from "../src/commands.ts";
import {
  type GuideSurface,
  type GuideTopic,
  renderGuide,
  renderText,
} from "../src/guide.ts";
import { CONTRACT_VERSION, ERROR_CODES } from "../src/index.ts";
import { LIMITS, SUPPORT_EMAIL } from "../src/limits.ts";
import { renderError, renderToolResult } from "../src/render/index.ts";
import {
  CANCEL_NEXT_STEP,
  ORDER_NEXT_STEP,
  PAY_NEXT_STEP,
  type RenderSurface,
  type ToolName,
  TOOLS,
} from "../src/tools.ts";

const SURFACES: readonly GuideSurface[] = ["mcp", "claude-skill", "cli"];
const TOPICS: readonly GuideTopic[] = ["main", "planning"];
const RENDERINGS = SURFACES.flatMap((surface) =>
  TOPICS.map((topic) => ({ surface, topic, label: `${surface} ${topic}` })),
);

/** The supplier's names, from the environment (a CI secret) so that this
 *  repository carries none. Unset, as on a fork or a laptop, there is nothing
 *  to look for and the check is skipped. */
const SUPPLIER_NAMES = (process.env.SUPPLIER_DENYLIST ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const SUPPLIER =
  SUPPLIER_NAMES.length > 0
    ? new RegExp(SUPPLIER_NAMES.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i")
    : null;
const NO_LIST = SUPPLIER ? false : "SUPPLIER_DENYLIST is not set";

/** Line breaks fall anywhere in Markdown prose. */
function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

function count(text: string, pattern: RegExp): number {
  return [...flat(text).matchAll(new RegExp(pattern, "g"))].length;
}

// What a model reads over MCP beside the server instructions, which have a
// budget and repeat none of it: a tool's description and the descriptions of
// its input's fields, an error's text, and the rules that end a result.

function descriptionOf(tool: ToolName): string {
  return TOOLS.find((t) => t.name === tool)!.description;
}

/** A tool's input as the JSON Schema an MCP client is given, to walk by its keys. */
function inputOf(tool: ToolName) {
  return z.toJSONSchema(TOOLS.find((t) => t.name === tool)!.input, { io: "input" }) as any;
}

/** A fixture's result or error as the text an MCP model reads. */
function overMcp(fixture: string): string {
  const { tool, data, envelope, status } = JSON.parse(
    readFileSync(new URL(`./fixtures/v1/${fixture}.json`, import.meta.url), "utf8"),
  );
  return tool ? renderToolResult(tool, data) : renderError(envelope, status);
}

/** An error's text over MCP, from its code and details. */
function errorOverMcp(code: string, status: number, details: object): string {
  return renderError({ error: { code, message: "A message.", retryable: false, requestId: "req_1", details } }, status);
}

// What a model with a skill reads beside the skill: the same texts, as the
// skill's surface words them. The Claude skill's tools answer as MCP does.
const RENDERED = { "claude-skill": "mcp", cli: "cli" } as const satisfies Record<string, RenderSurface>;
const SKILLS = ["claude-skill", "cli"] as const;

/** A fixture's result or error as `surface` words it. */
function textOn(surface: RenderSurface, fixture: string): string {
  const { tool, data, envelope, status } = JSON.parse(readFileSync(new URL(`./fixtures/v1/${fixture}.json`, import.meta.url), "utf8"));
  return tool ? renderToolResult(tool, data, surface) : renderError(envelope, status, surface);
}

/** An error's text as `surface` words it, from its code and details. */
function errorOn(surface: RenderSurface, code: string, status: number, details?: object, tool?: ToolName): string {
  return renderError({ error: { code, message: "A message.", retryable: false, requestId: "req_1", details } }, status, surface, { tool });
}

/** The help of a CLI flag. */
function flagHelp(command: string, flag: string): string {
  return COMMANDS.find((spec) => commandInvocation(spec) === `fortrip ${command}`)!.flags.find((f) => f.flag === flag)!.description;
}

describe("renderGuide", () => {
  it("the guides put the party on the right field and count hotels on each date", () => {
    assert.match(renderGuide("claude-skill", "main"), /`stay.rooms` for search and `rooms` for offers/);
    for (const surface of SURFACES) {
      assert.match(renderGuide(surface, "planning"), /covers up to 15 stays, one for each hotel on each date/);
    }
  });

  it("the planning guide prices flexible dates together, a call for each city, and adds up whole trips", () => {
    for (const surface of SURFACES) {
      const text = flat(renderGuide(surface, "planning"));
      const search = renderText("{{tool:hotels search}}", surface);
      const offers = renderText("{{tool:hotels offers}}", surface);
      for (const phrase of [
        `For flexible dates, shortlist hotels with one \`${search}\` on one of the dates, then price every date the user could take. One \`${offers}\` call covers up to ${LIMITS.offersStays} stays`,
        `For a split stay or several destinations, make one \`${offers}\` call for each city, with every date the user could be there.`,
        "Add up whole trips from the totals before any coupon and points: an order takes one coupon, and the points once, for all its legs.",
        "Say which dates couldn't be fetched, and which trips that leaves without a total.",
      ]) {
        assert.ok(text.includes(phrase), `${surface}: ${phrase}`);
      }
      // The limit is said once.
      assert.equal(count(text, /\b15 stays\b/g), 1, surface);
    }
  });

  it("the commands' table and the command's own summary count hotels on each date", () => {
    const row = renderGuide("cli", "main").split("\n").find((line) => line.startsWith("| `fortrip hotels offers` |"));
    assert.equal(row, "| `fortrip hotels offers` | Live offers (room type, meals, total and currency, cancellation terms) for up to 15 stays, hotels times dates |");
    assert.equal(COMMANDS.find((spec) => commandInvocation(spec) === "fortrip hotels offers")?.summary, "Live bookable offers for up to 15 stays, hotels times dates");
  });

  it("no guide states how to present hotels: an MCP result that shows a hotel includes it", () => {
    for (const surface of SURFACES) assert.doesNotMatch(renderGuide(surface, "main"), /Presenting hotels|show each hotel as a card/, surface);
    const hint = (name: string) => overMcp(name).split("\n\n").at(-2)!;
    assert.match(hint("search-shanghai-area"), /^Presentation: .* Call each "estimate from" price an estimate, for a room or for beds as its line says\. .* Never invent photos, ratings, reviews, prices, terms or coordinates\.$/);
    // Eight hotels on two dates are refused: the limit is of stays, not of hotels.
    assert.ok(hint("search-shanghai-area").includes(" Only get_hotel_offers says which hotels have a room and what it costs, for up to 15 stays in one call, hotels times dates: some will be full, so price more than you mean to show. "));
    // What a total is stands above the offers, and is said once.
    assert.match(hint("offers-one-hotel-room-types"), /^Presentation: .* an unknown one as unknown\. No room can be held for later: .* A hotel's name is /);
  });

  for (const { surface, topic, label } of RENDERINGS) {
    it(`${label}: every token and condition is resolved`, () => {
      const text = renderGuide(surface, topic);
      assert.doesNotMatch(text, /{{|}}/);
      assert.ok(text.trim().length > 0);
    });

    it(`${label}: tidy Markdown, ending in one newline`, () => {
      const text = renderGuide(surface, topic);
      assert.match(text, /[^\n]\n$/);
      assert.doesNotMatch(text, /\n\n\n/);
      assert.doesNotMatch(text, /[ \t]+\n/);
    });

    it(`${label}: never names an API path`, () => {
      assert.doesNotMatch(renderGuide(surface, topic), /\/api\//);
    });

    it(`${label}: never names the supplier`, { skip: NO_LIST }, () => {
      // Not doesNotMatch: its failure prints the pattern and the text.
      assert.ok(!(SUPPLIER as RegExp).test(renderGuide(surface, topic)), `${label} names the supplier`);
    });
  }

  for (const topic of TOPICS) {
    it(`claude-skill ${topic}: no npx, fortrip@latest or get_planning_guide (Directory Policy §2F)`, () => {
      const text = renderGuide("claude-skill", topic);
      assert.doesNotMatch(text, /\bnpx\b|fortrip@latest|get_planning_guide/);
    });
  }

  it("nothing points to a runtime guide", () => {
    for (const surface of SURFACES) {
      for (const topic of TOPICS) {
        const text = renderGuide(surface, topic);
        assert.doesNotMatch(text, /fortrip guide|get_planning_guide/, `${surface} ${topic}`);
      }
    }
    assert.equal(TOOLS.some((tool) => (tool.name as string) === "get_planning_guide"), false);
    assert.equal(COMMANDS.some((command) => (command.name as string) === "guide"), false);
  });

  // Claude Code before 2.1.296 cuts server instructions at 2,048 characters.
  it("the MCP instructions are at most 1,200 characters", () => {
    const text = renderGuide("mcp", "main");
    assert.ok(text.length <= 1200, `${text.length} characters`);
  });

  it("is the same text every time", () => {
    for (const { surface, topic } of RENDERINGS) {
      assert.equal(renderGuide(surface, topic), renderGuide(surface, topic));
    }
  });
});

describe("the settled rules (design §3.4)", () => {
  // One phrase per rule, each said once per main guide, so no guide can
  // state a rule twice in two ways.
  const SETTLED: Record<string, RegExp> = {
    "order duration": /(?:create_order|orders create)` can take about two minutes/,
    // A token payment answers once the hotel has, as long as an order can take.
    "payment duration": /(?:The call|It) can take about two minutes(?:: allow the command at least 3 minutes)?\. If it times out, read the order first\. Retry once with the same token only if still awaiting payment with no payment in progress\./,
    "guest name": new RegExp(`1–${LIMITS.guestName} characters`),
    "search too broad": /`search_too_broad`/,
    "offer changed": /`offer_changed`/,
    "price units": /the total is the whole stay for all rooms/,
    "payment link": /give the payment link exactly as shown/,
    "one party per call": /one party per call/,
  };

  // On MCP these ride with the tools (descriptions, inputs, error text, the
  // rules that end a result), where the model reads them next to the data,
  // not in the instructions.
  const WITH_THE_TOOLS = new Set([
    "guest name",
    "offer changed",
    "price units",
    "one party per call",
    "payment duration",
    "search too broad",
    "payment link",
    "order duration",
  ]);

  // The skills leave these four to the same texts: a model with a skill
  // reads them at the moment it acts.
  const NOT_IN_THE_SKILLS = new Set(["guest name", "search too broad", "offer changed", "price units"]);
  // The Claude skill leaves how long an order takes to create_order's
  // description; the CLI skill says it, with the time to allow the command.
  const inTheDescription = (surface: GuideSurface, rule: string) => surface === "claude-skill" && rule === "order duration";

  for (const surface of SURFACES) {
    for (const [rule, pattern] of Object.entries(SETTLED)) {
      const times =
        WITH_THE_TOOLS.has(rule) && (surface === "mcp" || NOT_IN_THE_SKILLS.has(rule) || inTheDescription(surface, rule)) ? 0 : 1;
      it(`${surface} main states "${rule}" ${times === 1 ? "exactly once" : "nowhere"}`, () => {
        assert.equal(count(renderGuide(surface, "main"), pattern), times);
      });
      it(`${surface} planning states "${rule}" at most once`, () => {
        assert.ok(count(renderGuide(surface, "planning"), pattern) <= 1);
      });
    }
  }

  it("on MCP, the rules of the data ride with the tools: a description, a field's description, an error's text or the result's own lines", () => {
    const tools = flat(
      TOOLS.map((t) => `${t.description} ${JSON.stringify(z.toJSONSchema(t.input, { io: "input" }))}`).join(" "),
    );
    // Price units: the legend of an offers result.
    assert.match(
      overMcp("offers-one-hotel-room-types"),
      /^total = the whole stay and every room, the amount charged; the average per room-night is that total divided by rooms and nights, for comparison only\./m,
    );
    // One party per call: the rooms field of get_hotel_offers, and the error.
    assert.equal(inputOf("get_hotel_offers").properties.rooms.description, "The party (adults, children's ages), the same in every room and on every date. Rooms that differ take a call per party, and go in one order.");
    assert.ok(errorOverMcp("stay_unsupported", 422, { reason: "mixed_occupancy" }).endsWith("Every room must have the same party: ask once per party, with each child's own age, then order the offers together."));
    // Offer changed: the error's text.
    const offer = JSON.parse(readFileSync(new URL("./fixtures/v1/offers-one-hotel-room-types.json", import.meta.url), "utf8")).data.dates[0].hotels[0].offers[0];
    assert.ok(
      errorOverMcp("offer_changed", 409, {
        changes: [{ field: "total", previous: { amount: "300.00", currency: "USD" }, current: offer.total, worse: true }],
        offer,
        offerId: "off_Changed0000000000000",
      }).endsWith(
        "Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it.\nOn their yes, send create_order again with every item, the new offer in this one's place.",
      ),
    );
    // Guest names: the fields.
    assert.match(tools, /in Latin letters as on the passport/);
    // A search's prices: the pricing field, and the legend of a search result.
    assert.match(tools, /`indicative` adds an indicative price per hotel and needs a stay/);
    assert.match(
      overMcp("search-shanghai-area"),
      /prices are estimates for these dates, from the lowest price last read for each hotel: maybe days old, and not for this party; only offers can be booked/,
    );
    // How long an order and a payment take: the two descriptions.
    assert.match(
      descriptionOf("create_order"),
      /The call can take about two minutes\. If it times out, repeat the same call: it returns the same order\./,
    );
    assert.match(
      tools,
      /It answers once the suppliers have answered, usually with the order confirmed, otherwise confirming, or failed if refused, its payment released: tell the user the status it answers\. The call can take about two minutes\. If it times out, read the order first\. Retry once with the same token only if still awaiting payment with no payment in progress\./,
    );
  });

  it("price units: the legend of an offers result says the total is the whole stay and every room, the amount charged", () => {
    for (const surface of ["mcp", "cli"] as const) {
      assert.match(
        textOn(surface, "offers-one-hotel-room-types"),
        /^total = the whole stay and every room, the amount charged; the average per room-night is that total divided by rooms and nights, for comparison only\./m,
        surface,
      );
    }
  });

  it("no surface or topic mentions approx or 'in USD for offers'; the currency of every price is the currency field's to say", () => {
    for (const { surface, topic } of RENDERINGS) {
      const text = flat(renderGuide(surface, topic));
      assert.doesNotMatch(text, /approx|in USD for offers|display-?currency/i, `${surface} ${topic}`);
    }
    for (const surface of SURFACES) {
      assert.equal(count(renderGuide(surface, "main"), /in the request's `(--)?currency`/), 0, surface);
    }
    for (const text of [inputOf("get_hotel_offers").properties.currency.description, flagHelp("hotels offers", "currency")]) {
      assert.match(text, /^The currency of the prices you last showed the user, or the one they ask for\./);
    }
    // What the skills keep: one currency, never converted, and how to get another.
    for (const surface of SKILLS) {
      const arg = surface === "cli" ? "--currency" : "currency";
      const rule = `Every price of an answer is in one currency; don't convert it. For another currency, ask again with \`${arg}\`, and use the same one for the offers`;
      assert.ok(flat(renderGuide(surface, "main")).includes(`${rule} and an eSIM.`), surface);
      assert.ok(flat(renderGuide(surface, "main", { esim: false })).includes(`${rule}.`), surface);
    }
  });

  it("no surface or topic says the payment page may charge in the card's local currency", () => {
    for (const { surface, topic, label } of RENDERINGS) {
      assert.doesNotMatch(flat(renderGuide(surface, topic)), /local currency|Stripe's rate|Adaptive Pricing/i, label);
    }
  });

  it("search too broad: the error's text says to ask which locality unless one is named, and how to pass it back by id", () => {
    // The error says it, above the localities it lists, and gives the form that passes one back: by its id.
    assert.ok(
      overMcp("error-search-too-broad-bali").includes(
        'Next: show the user these localities and ask which they prefer, unless their request already names one of them; then search again with destination { kind: "locality", placeId: "<id>" } and the same text, filters, stay and sort.',
      ),
    );
    assert.ok(
      textOn("cli", "search-shanghai-area").includes("Localities: pass one back as --locality <placeId>, never the name."),
    );
    for (const surface of SKILLS) assert.doesNotMatch(renderGuide(surface, "planning"), /too broad to price/, surface);
    assert.match(
      flat(renderGuide("mcp", "planning")),
      /too broad to price, show its localities and ask the user which they prefer, unless the request already names one of them/,
    );
  });

  it('"4 stars" leaves out 4.5 unless the user means exactly 4: once for each reader, in SKILL.md or the MCP planning guide', () => {
    for (const { surface, topic, label } of RENDERINGS) {
      const says = (surface === "mcp") === (topic === "planning");
      assert.equal(
        count(renderGuide(surface, topic), /"4 stars" as [^.]*leaves out 4\.5: unless the user means exactly 4, use [^.]* or ask/),
        says ? 1 : 0,
        label,
      );
    }
  });

  it("offer changed: the error's text says to show every change and ask again, for an order and for a price match", () => {
    const offer = JSON.parse(readFileSync(new URL("./fixtures/v1/offers-one-hotel-room-types.json", import.meta.url), "utf8")).data.dates[0].hotels[0].offers[0];
    const details = { offerId: offer.offerId, changes: [{ field: "total", previous: { amount: "300.00", currency: "USD" }, current: offer.total, worse: true }], offer };
    for (const surface of ["mcp", "cli"] as const) {
      const ordered = errorOn(surface, "offer_changed", 409, details, "create_order");
      assert.match(ordered, /^Offer \S+ changed:\n- total: USD 300\.00 → [^\n]* \(worse\)\nNew offer:\n/m, surface);
      assert.ok(
        ordered.includes("Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it."),
        surface,
      );
      // A price-match request answers it too, and is asked again, not ordered.
      assert.ok(
        errorOn(surface, "offer_changed", 409, details, "request_price_match").includes("Show the user these changes, then request the price match on the new offer: "),
        surface,
      );
    }
  });

  it("one party per call: offers once per party, then one order", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /one party per call[^.]*get offers once per party, then order them together/,
        surface,
      );
    }
  });

  it("guests: never invented (the skills); at least one per room, as on the passport (the guests field and --guest's help)", () => {
    for (const surface of SKILLS) {
      assert.match(flat(renderGuide(surface, "main")), /once, with every offer the user picked; never invent guests\./, surface);
    }
    assert.match(
      flagHelp("orders create", "guest"),
      /at least one per room of the hotel's offer, no more than the room sleeps\. Names in Latin letters as on the passport; accents are fine \(Müller → Mueller\)\.$/,
    );
    // The fields the rooms and the guests are given in say it.
    const rooms = inputOf("create_order").properties.items.items.properties.hotel.properties.rooms;
    assert.equal(rooms.description, "One entry per room of the offer, in order, not one per adult.");
    assert.match(rooms.items.properties.guests.description, /^Guests staying in this room: at least one, .* Never invent a guest\.$/);
  });

  it("destinations: a name needs its country (the skills and the field); ambiguity means asking the user unless their words settle it (the error's text)", () => {
    for (const surface of SKILLS) {
      const text = flat(renderGuide(surface, "main"));
      // D9: the API never guesses a country, so neither does the agent.
      assert.match(text, /The country is required: ask the user when it isn't clear/, surface);
      assert.doesNotMatch(text, /`destination_ambiguous`/, surface);
    }
    // The error says what to do with several places of one name, and the fields of a place by name the rest.
    assert.ok(
      overMcp("error-destination-ambiguous-suzhou").includes(
        'If what the user said, or what travellers usually mean by the name, makes clear which one they mean, search it with destination { kind: "place", placeId: "<id>" }; otherwise ask the user which one first:',
      ),
    );
    assert.ok(
      textOn("cli", "error-destination-ambiguous-suzhou").includes("makes clear which one they mean, search it with --place <id>; otherwise ask the user which one first:"),
    );
    const byName = inputOf("search_hotels").properties.destination.oneOf.find(
      (kind: { properties: { kind: { const: string } } }) => kind.properties.kind.const === "place_name",
    ).properties;
    assert.equal(byName.countryCode.description, "ISO 3166-1 alpha-2 country the place is in, e.g. JP. Ask the user when it is unclear.");
    assert.equal(
      byName.name.description,
      "The place name, in any language, e.g. Tokyo or 东京. It must match the place's name exactly: accents and periods count. Its region may follow a comma: Otaru, Hokkaido.",
    );
  });

  it('"not listed" is not "no"', () => {
    for (const surface of SURFACES) {
      assert.match(flat(renderGuide(surface, "main")), /"[Nn]ot listed"[^.]* not "no"/, surface);
    }
  });

  // The link is named as the order's text shows it ("Payment link"), not
  // by a field of the JSON a model does not read.
  it("the payment link: given exactly as shown, never rebuilt", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /give the payment link exactly as shown/,
        surface,
      );
      assert.match(flat(renderGuide(surface, "main")), /exactly as shown \(it is not in quotes; don't shorten, rebuild or re-encode it\)/, surface);
    }
    // Over MCP the rule that ends the order's text says it, right under the link.
    assert.match(overMcp("order-awaiting-payment"), /give them the payment link exactly as shown\.$/);
  });

  it("speaks of offers, orders and the API's own fields", () => {
    for (const { surface, topic, label } of RENDERINGS) {
      const text = flat(renderGuide(surface, topic));
      assert.doesNotMatch(
        text,
        /live rates?|\b(the|a) rate\b|rate plan|paymentUrl|statusUrl|orderUrl|totalPrice|dailyPrices|boardCode|maxMatches|ratePlan|\bfx\b|`amount`|`terms`|\bbooking\b/i,
        label,
      );
    }
  });
});

describe("consent before the payment link, on every surface", () => {
  // Conditions decide what each surface shows, so one misplaced {{#if}}
  // could drop a consent step from one surface without any other error.
  for (const surface of SURFACES) {
    const book = renderText("{{tool:orders create}}", surface);

    // The server instructions have a budget: over MCP the rule is the one
    // that ends the order's text, below.
    if (surface !== "mcp") {
      it(`${surface} main: order only the picked offer, show the charge and terms, ask, wait`, () => {
        const text = flat(renderGuide(surface, "main"));
        for (const phrase of [
          `Call \`${book}\` once, with every offer the user picked`,
          "end that reply by asking the user to confirm, and wait for a clear yes",
          "give the payment link exactly as shown",
        ]) {
          assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), phrase);
        }
        assert.match(
          text,
          /[Ss]how (the user )?the order's total[^.]*currency[^.]*each item[^.]*every term/,
        );
      });
    }

    // The consent steps are SKILL.md's, which a skill's planning reference
    // points back to; the MCP planning guide has no SKILL.md to point to.
    it(`${surface} planning: ${surface === "mcp" ? "the link only after the user confirms what book returned" : "leaves the consent steps to SKILL.md"}`, () => {
      const text = flat(renderGuide(surface, "planning"));
      const phrases = [
        `Call \`${book}\` once, with every offer the user picked`,
        `give its payment link only after the user confirms the total, currency, stay and terms of the order \`${book}\` returned`,
      ];
      for (const phrase of phrases) assert.equal(text.includes(phrase), surface === "mcp", phrase);
      if (surface !== "mcp") assert.ok(text.includes("The rules in SKILL.md still apply."));
      // One order for every leg: said once.
      assert.equal(count(text, new RegExp(`in one \`${book}\` call|\`${book}\` once`, "g")), 1);
    });
  }
});

describe("consent over MCP: the rules that end a result, and the tools' own words", () => {
  it("order only the offer the user asked to book; show the charge and terms, ask, wait, then give the link", () => {
    assert.match(descriptionOf("create_order"), /^Create an unpaid order when the user asks to book offers from get_hotel_offers or search_esims\./);
    assert.match(
      ORDER_NEXT_STEP,
      /^Before you give the user an order's payment link, show them its total and currency \(with any coupon and points, and what each took off\), each item [^.]*, the contact [^.]*, any special requests and every term [^.]*, then end your reply by asking them to confirm, and wait for a clear yes\. Only after they say yes, give them the payment link exactly as shown\.$/,
    );
    // It is the last thing a model reads of an order with a payment link,
    // unless the order can be paid by token: then the pay rule, which
    // repeats it, is.
    assert.ok(overMcp("order-awaiting-payment").endsWith(`\n\n${ORDER_NEXT_STEP}`));
    assert.ok(overMcp("order-payable-by-token").endsWith(`\n\n${ORDER_NEXT_STEP}\n\n${PAY_NEXT_STEP}`));
    assert.match(PAY_NEXT_STEP, /Pay one way only: either give the payment link or call pay_order\./);
    assert.match(PAY_NEXT_STEP, /then end your reply by asking them to confirm, and wait for a clear yes\./);
  });

  it("the payment link is for whoever holds it, and a replaced order's link is not to be paid", () => {
    assert.match(descriptionOf("create_order"), /anyone holding the link can pay\./);
    assert.match(
      descriptionOf("create_order"),
      /An offer in the user's unpaid order, sent again, makes a new order that replaces that one; an offer in a paid order is not ordered again\./,
    );
  });

  it("cancel a paid order only after a yes to the penalty and the refund (the cancel rule), an unpaid one on the user's word (its own Cancel line)", () => {
    assert.match(
      CANCEL_NEXT_STEP,
      /^Before you call cancel_order with maximumPenalty, show the user what is cancelled \(for a hotel: hotel, dates\) and the penalty, the refund and any coupon or points on its Cancel line \(amount and currency\), then end your reply by asking them to confirm the cancellation, and wait for a clear yes\./,
    );
    assert.ok(overMcp("order-confirmed").endsWith(`\n\n${CANCEL_NEXT_STEP}`));
    assert.match(
      overMcp("order-awaiting-payment"),
      /^Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order \(only after the user says they no longer want it: call cancel_order /m,
    );
  });

  // The new one first: cancelled before it, the old stay may be the only one the user has.
  it("a change is a new order, then the old one cancelled; only a cancellation the tool can't make goes to support", () => {
    assert.ok(
      descriptionOf("create_order").endsWith(
        ` To change a paid order, make a new one; cancel the old one once that is confirmed. For a cancellation cancel_order can't make, the user emails ${SUPPORT_EMAIL} with the order's reference.`,
      ),
    );
  });
});

describe("consent before cancelling an order", () => {
  for (const surface of ["claude-skill", "cli"] as const) {
    const cancel = renderText("{{tool:orders cancel}}", surface);
    const penalty = renderText("{{arg:maximumPenalty}}", surface);

    it(`${surface} main: show the stay, the penalty and the refund, ask, wait, then pass the penalty shown`, () => {
      const text = flat(renderGuide(surface, "main"));
      assert.match(text, /Show the user what is cancelled[^.]*the penalty, the refund and any coupon or points on the Cancel line \(amount and currency\)/);
      assert.ok(
        text.includes("End that reply by asking the user to confirm the cancellation, and wait for a clear yes"),
      );
      // The call is the one the Cancel line gives, with the order's own penalty in it.
      assert.ok(
        text.includes(
          `Then ${surface === "cli" ? "run the command" : "make the call"} the Cancel line gives, exactly as shown: \`${cancel}\` with \`${penalty}\` set to the penalty on that line`,
        ),
      );
      assert.match(text, /Never state a refund the order's text doesn't show, and never choose or work out an amount yourself/);
      assert.match(text, /A refund of 0 means nothing is paid back: say so plainly\./);
      // What a cancellation that did not go through means is the error's own text.
      assert.doesNotMatch(text, /cancellation_changed|order_not_cancellable/);
      const changed = errorOn(RENDERED[surface], "cancellation_changed", 409, {
        orderId: "ord_BundAwaiting00000000",
        status: "confirmed",
        cancel: { blockedBy: null, penalty: { amount: "120.00", currency: "USD" }, refund: { amount: "245.00", currency: "USD" }, returnsCoupon: null },
        items: [],
      }).split("\n");
      assert.equal(changed[0], "Error cancellation_changed (HTTP 409): the status or cancellation terms changed since consent; nothing was cancelled.");
      assert.equal(changed[1], "Order ord_BundAwaiting00000000 now reads confirmed. Its Cancel line:");
      assert.match(changed[2]!, /^Cancel: can cancel now: penalty USD 120\.00, refund USD 245\.00 /);
      assert.equal(changed[3], "The user's earlier yes no longer counts: ask again.");
      assert.match(changed[4]!, /show the user what is cancelled \(for a hotel: hotel, dates\) and the penalty, the refund and any coupon or points on its Cancel line \(amount and currency\), then end your reply by asking them to confirm the cancellation, and wait for a clear yes\./);
      assert.ok(
        errorOn(RENDERED[surface], "order_not_cancellable", 409, {
          orderId: "ord_BundAwaiting00000000",
          status: "confirmed",
          cancel: { blockedBy: "service_ended", penalty: null, refund: null, returnsCoupon: null },
          items: [],
        }).startsWith("Error order_not_cancellable (HTTP 409): the order can't be cancelled now, and nothing changed.\nWhat blocks it: the service is over (for a hotel, from the day after check-out); "),
      );
    });
  }

  // A dated example goes stale, and a stay in the past is refused: dates are placeholders.
  it("no guide gives an example with a calendar date", () => {
    for (const surface of ["claude-skill", "cli", "mcp"] as const) {
      for (const topic of ["main", "planning"] as const) {
        assert.doesNotMatch(renderGuide(surface, topic), /--(?:check-in|check-out|dates) \d|"check(?:In|Out)": "\d/, `${surface} ${topic}`);
      }
    }
    assert.match(renderGuide("cli", "main"), /--check-in YYYY-MM-DD/);
    assert.match(renderGuide("cli", "main"), /--dates YYYY-MM-DD:YYYY-MM-DD/);
  });

  // An unpaid order is cancelled only on the user's word, by the call its own
  // Cancel line gives: the one call, its penalty 0. The line says all of it.
  for (const surface of SKILLS) {
    it(`${surface}: an unpaid order's own Cancel line says it is cancelled for nothing, only once the user no longer wants it`, () => {
      const call = surface === "cli" ? "run `fortrip orders cancel ord_BundAwaiting00000000 --max-penalty 0.00 --expected-status awaiting_payment`" : "call cancel_order \\{ orderId: \"ord_BundAwaiting00000000\", expectedStatus: \"awaiting_payment\", maximumPenalty: \\{ amount: \"0\\.00\", currency: \"USD\" \\} \\}";
      assert.match(
        textOn(RENDERED[surface], "order-awaiting-payment"),
        new RegExp(`^Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order \\(only after the user says they no longer want it: ${call}\\)$`, "m"),
      );
      const text = flat(renderGuide(surface, "main"));
      assert.doesNotMatch(text, /Cancel an unpaid order|close: true|--close/);
      // A payment under way is a blocker of order_not_cancellable, not a code of its own.
      assert.doesNotMatch(text, /payment_in_progress/);
    });
  }
});

describe("the MCP instructions", () => {
  const text = flat(renderGuide("mcp", "main"));

  it("carry the cross-tool rules", () => {
    for (const phrase of [
      "Never ask for, accept or pass on payment card details; payment happens only on the payment link or, by token, through `pay_order`.",
      "Follow the rules that end each result.",
      "Never ask the user to paste a token",
      "If a tool says the user isn't signed in, have them sign in to Fortrip in their app, then make the call again.",
    ]) {
      assert.ok(text.includes(phrase), phrase);
    }
  });

  // Some clients show the model the first 512 characters and no tool: what
  // Fortrip is for, and when to use it, is said within them.
  it("say first what Fortrip does and when to use it, in 512 characters", () => {
    const first = (esim: boolean) => renderGuide("mcp", "main", { esim }).split("\n\n")[0]!;
    assert.equal(
      first(true),
      "Fortrip books real hotel rooms and travel eSIMs. Use it when the user needs a place to stay or data abroad, asks what a stay costs, wants to hear when a room gets cheaper, or asks about, changes or cancels something they booked. One payment covers several stays and eSIMs. Follow the rules that end each result.",
    );
    assert.equal(
      first(false),
      "Fortrip books real hotel rooms. Use it when the user needs a place to stay, asks what a stay costs, wants to hear when a room gets cheaper, or asks about, changes or cancels something they booked. One payment covers several stays. Follow the rules that end each result.",
    );
    for (const esim of [true, false]) assert.ok(first(esim).length <= 512, String(first(esim).length));
  });

  // They are cut short by some clients and have a budget: what a tool's
  // description, an error's text or a result's closing rule says is said
  // there, next to the data, and not here again.
  it("repeat none of the rules that end a result", () => {
    for (const tokenPay of [true, false]) {
      const instructions = flat(renderGuide("mcp", "main", { tokenPay }));
      assert.doesNotMatch(instructions, /wait for a clear yes|Cancel line/, String(tokenPay));
    }
    for (const rule of [ORDER_NEXT_STEP, CANCEL_NEXT_STEP]) assert.match(rule, /wait for a clear yes/);
    assert.match(CANCEL_NEXT_STEP, /Cancel line/);
  });

  // The list is written for MCP alone: its sentences are the skill's own.
  it("say in their last two lines what the Claude skill says, word for word", () => {
    const skill = renderGuide("claude-skill", "main").replaceAll("fortrip:", "");
    const bullets = renderGuide("mcp", "main").split("\n").filter((line) => line.startsWith("- "));
    assert.equal(bullets.length, 4);
    for (const bullet of bullets.slice(-2)) assert.ok(skill.includes(bullet.slice(2)), bullet);
  });

  // The client lists the tools, each with its description.
  it("name no tool but the one that pays, as the server does", () => {
    const named = [...text.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(([, name]) => name);
    assert.deepEqual(named, ["pay_order"]);
    assert.doesNotMatch(text, /fortrip:|fortrip hotels|fortrip orders|--room/);
  });

  it("leave to the tools what they carry", () => {
    // A place's country is asked for where it is given: the field's description.
    for (const pattern of [/`offer_changed`/, /\bindicative\b/i, /`countryCode`/]) {
      assert.equal(count(text, pattern), 0, String(pattern));
    }
  });
});

describe("the Claude skill", () => {
  const main = renderGuide("claude-skill", "main");

  it("leaves each tool to its own description (the CLI skill keeps its command table), and keeps the payment-link sequence", () => {
    assert.doesNotMatch(main, /^\| /m);
    const cli = renderGuide("cli", "main");
    assert.match(cli, /^\| Command \| Returns \|$/m);
    for (const { name } of TOOLS) {
      const command = commandInvocation(COMMANDS.find((spec) => spec.tool === name)!);
      assert.match(cli, new RegExp(`^\\| \`${command}\` \\|`, "m"), name);
    }
    assert.match(main, /^## Before giving the payment link$/m);
    assert.match(main, /^1\. Show the user the order's total/m);
    assert.match(main, /^2\. End that reply by asking the user to confirm/m);
    assert.match(main, /^3\. Then pay one way only: give the payment link exactly as shown/m);
  });

  it("points to its planning reference file, and has no CLI text", () => {
    assert.match(main, /\[references\/planning\.md\]\(references\/planning\.md\)/);
    assert.doesNotMatch(main, /--room|exit code|fortrip hotels|fortrip orders/i);
  });

  it("names tools as fortrip:<tool>", () => {
    const planning = renderGuide("claude-skill", "planning");
    for (const text of [main, planning]) {
      assert.doesNotMatch(text, /(?<!fortrip:)\b(search_hotels|get_hotel|get_hotel_offers|create_order|get_order|list_orders)\b/);
    }
  });
});

describe("the CLI guide", () => {
  const main = flat(renderGuide("cli", "main"));
  const planning = flat(renderGuide("cli", "planning"));

  it("states the booking contract", () => {
    for (const phrase of [
      "When it says it is retryable, retry once, waiting first as long as it says; otherwise, when it gives no next step, tell the user instead of guessing.",
      // Consent.
      "give the payment link exactly as shown",
      "Never ask for, accept or pass on payment card details",
      "run it again with identical flags",
      "allow the command at least 3 minutes",
      "can carry `warning`",
      // Sign-in, CLI options and support.
      "exits with code **3**",
      "`loginUrl`",
      "`userCode`",
      "Never ask the user to paste a token",
      "the user can set `FORTRIP_TOKEN` instead",
      "`--json`",
      "`fortrip orders get`",
      "support@fortrip.ai",
    ]) {
      assert.ok(main.includes(phrase), phrase);
    }
    // `--body` is the commands' own option to describe, in their help.
    assert.ok(!main.includes("--body"));
    for (const command of ["hotels search", "hotels offers", "orders create"]) {
      const spec = COMMANDS.find((c) => commandInvocation(c) === `fortrip ${command}`)!;
      assert.match((spec.options ?? []).find((option) => option.flag === "body")!.description, /^The raw request body as a JSON object/, command);
    }
  });

  it("says of the account what the tool's description says over MCP: when to read what was done and noted, when to add to it, and who deletes it and where", () => {
    const row = renderGuide("cli", "main").split("\n").find((line) => line.startsWith("| `fortrip account` |")) ?? "";
    const command = COMMANDS.find((spec) => spec.tool === "manage_account")!;
    const tool = TOOLS.find(({ name }) => name === "manage_account")!;
    for (const said of [/goes back to something you don't know of/, /you look nothing up/, /Only the user can delete .+, at https:\/\/fortrip\.ai\/memory/]) {
      assert.match(tool.description, said);
      assert.match(row, said);
    }
    assert.match(row, /`--note` passes a note on/);
    assert.match(command.summary, /did and noted, .+ https:\/\/fortrip\.ai\/memory/);
  });

  it("names no API path, token or flag the CLI doesn't have", () => {
    for (const text of [main, planning]) {
      assert.doesNotMatch(text, /fortrip skill|fth_|\/api\//);
    }
    assert.doesNotMatch(main, /--rooms \d|--adults/);
  });

  it("the planning guide leaves confirmation and the one-party rule to SKILL.md", () => {
    assert.ok(planning.includes("The rules in SKILL.md still apply."));
    assert.ok(main.includes("End that reply by asking the user to confirm, and wait for a clear yes."));
    assert.ok(!planning.includes("payment link only after"));
    // The one-party rule lives in SKILL.md, which planning.md points back to.
    assert.ok(main.includes("Offers take one party per call"));
    assert.ok(!planning.includes("Offers take one party per call"));
  });

  it("names only flags the CLI has", () => {
    const known = new Set([
      ...COMMANDS.flatMap((spec) => [
        ...spec.flags.map((flag) => flag.flag),
        ...(spec.options ?? []).map((option) => option.flag),
      ]),
      ...GLOBAL_FLAGS.map((option) => option.flag),
    ]);
    for (const text of [main, planning]) {
      for (const [, flag] of text.matchAll(/(?<![\w-])--([a-z][a-z-]*)/g)) {
        assert.ok(known.has(flag as string), `--${flag}`);
      }
    }
  });

  it("pins the CLI in the guide even before skill packaging", () => {
    assert.ok(main.includes(`npx -y fortrip@${CONTRACT_VERSION} <command>`));
    assert.doesNotMatch(main, /fortrip@(?:latest|next)\b/);
  });

  it("names only commands the CLI has, with their group", () => {
    const invocations = new Set(COMMANDS.map(commandInvocation));
    const groups = new Set<string>(COMMAND_GROUPS.map((group) => group.name));
    let named = 0;
    for (const text of [main, planning]) {
      for (const [, first, second] of text.matchAll(/`fortrip ([a-z-]+)(?: ([a-z-]+))?/g)) {
        // A group alone (`fortrip hotels --help`) is its help.
        if (groups.has(first as string) && second === undefined) continue;
        const invocation = groups.has(first as string)
          ? `fortrip ${first} ${second}`
          : `fortrip ${first}`;
        assert.ok(invocations.has(invocation), invocation);
        named++;
      }
    }
    assert.ok(named > 10, `${named} commands named`);
  });

});

describe("the full guides", () => {
  for (const surface of SKILLS) {
    const main = renderGuide(surface, "main");
    const book = renderText("{{tool:orders create}}", surface);
    const on = RENDERED[surface];

    it(`${surface}: the rules of the full guide`, () => {
      const text = flat(main);
      for (const pattern of [
        // Text matching (§7.5).
        /Punctuation doesn't/,
        /may use a close reading of it[^.]*, and a note says so/,
        /a misspelt word on its own \("Shangahi"\) finds nothing/,
        /distinctive words/,
        // Stars (§7.7).
        /"4 stars" as [^.]*leaves out 4\.5/,
        // Amenities (§7.7).
        /"not listed" is not "absent"/,
        // Indicative versus offer prices (§7.9).
        /indicative[^.]*not bookable/,
        // A different party per room (§4).
        /one party per call, every room the same: for different parties, get offers once per party, then order them together\./,
        // Purchases the protocol blocks (§10.1).
        /change an unpaid order.{0,200}?again with its offers: the new order replaces it, and only the new link can be paid/,
      ]) {
        assert.match(text, pattern, String(pattern));
      }
      assert.ok(text.includes(`\`${book}\``));
    });

    // The guide names no error code: each error's text says what to do.
    it(`${surface}: what to do on an error is the error's own text, and after payment the order's`, () => {
      for (const code of Object.keys(ERROR_CODES)) assert.ok(!main.includes(`\`${code}\``), code);
      const order = "ord_BundAwaiting00000000";
      // A different party per room (§4): offers refuse it, and a search says what it did.
      assert.ok(errorOn(on, "stay_unsupported", 422, { reason: "mixed_occupancy" }).includes("\nEvery room must have the same party: ask once per party, with each child's own age, then order the offers together."));
      // The limits of a stay.
      assert.ok(
        errorOn(on, "stay_unsupported", 422, { reason: "max_nights", max: LIMITS.nights }).includes(
          `\nAt most ${LIMITS.nights} nights per stay: ask the user whether to split it into consecutive stays. Get offers for each: one order can hold them all, paid once.`,
        ),
      );
      assert.ok(
        errorOn(on, "stay_unsupported", 422, { reason: "too_far_ahead", latestCheckIn: "2027-12-30" }).includes(
          "\nNo hotel takes a check-in after 2027-12-30 yet, and many open their dates later than that. One more day opens each day: tell the user, and ask for other dates.",
        ),
      );
      // Destinations (§7.2). A landmark by name is searched near its coordinates.
      const near = `If the place is a landmark, a station, an address or a district and you know where it is, search near its coordinates: ${on === "cli" ? "--point <lat,lng>" : 'destination { kind: "point", location: { lat, lng } }'}.`;
      const none = (name: string) => `\nNo place named "${name}" in GR. Names match exactly, accents and periods included: check the spelling, or try another name for the place.`;
      assert.ok(
        errorOn(on, "destination_not_found", 404, { reason: "no_match", name: "Atlantis", countryCode: "GR", nameAsText: 3 }).includes(
          `${none("Atlantis")} 3 hotels have "Atlantis" in their name or address: it can be searched as text. ${near}`,
        ),
      );
      assert.ok(errorOn(on, "destination_not_found", 404, { reason: "no_match", name: "Mystras", countryCode: "GR", nameAsText: null }).includes(`${none("Mystras")} ${near}`));
      assert.match(textOn(on, "search-shanghai-area"), /^Localities: pass one back as (?:destination \{ kind: "locality", placeId \}|--locality <placeId>), never the name\./m);
      // Purchases the protocol blocks (§10.1).
      assert.match(
        errorOn(on, "offer_already_ordered", 409, { orderId: order, reference: "FT-7KQ2MX" }),
        /has this offer and is paid or being paid: read it with [^.]*\. For another booking, search again and order a new offer\./,
      );
      assert.ok(errorOn(on, "ordering_paused", 503).includes("\nTell the user, and try again later."));
      // After payment (§4): the order's own lines say its status and what to do.
      assert.match(textOn(on, "order-confirming"), /it is still being confirmed by its supplier; read the order again when the user next asks, not in a loop/);
      assert.match(textOn(on, "order-failed"), /^Why it failed: /m);
    });

    // The skills give no limits: the field that takes a value says its range.
    it(`${surface}: the limits are the contract's, in the fields and the flags' help`, () => {
      assert.doesNotMatch(flat(main), /Limits: /);
      const rooms = inputOf("search_hotels").properties.stay.properties.rooms;
      assert.equal(rooms.description, `The rooms wanted, 1 to ${LIMITS.rooms}, each with its party.`);
      assert.equal(rooms.items.properties.adults.maximum, LIMITS.adultsPerRoom);
      assert.equal(rooms.items.properties.childrenAges.maxItems, LIMITS.childrenPerRoom);
      assert.equal(rooms.items.properties.childrenAges.items.maximum, LIMITS.childAgeMax);
      assert.equal(inputOf("get_hotel_offers").properties.hotelIds.maxItems, LIMITS.offersHotels);
      assert.match(flagHelp("hotels offers", "hotel"), new RegExp(`repeat for each, up to ${LIMITS.offersHotels}\\.$`));
    });
  }
});

describe("renderText", () => {
  it("renders tools for each surface", () => {
    assert.equal(renderText("{{tool:hotels search}}", "mcp"), "search_hotels");
    assert.equal(renderText("{{tool:hotels search}}", "claude-skill"), "fortrip:search_hotels");
    assert.equal(renderText("{{tool:hotels search}}", "cli"), "fortrip hotels search");
    assert.equal(renderText("{{tool:hotels get}}", "cli"), "fortrip hotels get");
    assert.equal(renderText("{{tool:hotels offers}}", "mcp"), "get_hotel_offers");
    assert.equal(renderText("{{tool:orders list}}", "cli"), "fortrip orders list");
    assert.equal(renderText("{{tool:orders get}}", "mcp"), "get_order");
    assert.equal(renderText("{{tool:orders create}}", "mcp"), "create_order");
    assert.equal(renderText("{{tool:orders create}}", "claude-skill"), "fortrip:create_order");
    assert.equal(renderText("{{tool:whoami}}", "cli"), "fortrip whoami");
  });

  it("renders args as fields, or as the CLI's flags", () => {
    assert.equal(renderText("{{arg:stay.rooms}}", "mcp"), "stay.rooms");
    assert.equal(renderText("{{arg:stay.rooms}}", "claude-skill"), "stay.rooms");
    assert.equal(renderText("{{arg:stay.rooms}}", "cli"), "--room");
    assert.equal(renderText("{{arg:items.offerId}}", "cli"), "--offer");
    assert.equal(renderText("{{arg:stay.checkIn}}", "cli"), "--check-in");
  });

  it("renders limits and the support address", () => {
    assert.equal(renderText("{{limit:nights}}", "cli"), String(LIMITS.nights));
    assert.equal(renderText("{{support}}", "mcp"), SUPPORT_EMAIL);
  });

  it("renders a distance in meters as kilometres, and nothing else that way", () => {
    assert.equal(renderText("{{km:radiusMetersDefault}}", "cli"), `${LIMITS.radiusMetersDefault / 1000} km`);
    assert.equal(renderText("{{km:radiusMetersMax}}", "mcp"), "80 km");
    for (const text of ["{{km:nights}}", "{{km:radiusMeters}}", "{{km:rooms}}"]) {
      assert.throws(() => renderText(text, "cli"), /guide/i, text);
    }
  });

  // A radius reads as a distance; the number the field takes stands beside it.
  it("the skills give the search radii with a unit, and the field's own number", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const text = renderGuide(surface, "main");
      const field = renderText("{{arg:destination.radiusMeters}}", surface);
      assert.ok(
        text.includes(`cover a circle of 8 km; \`${field}\` sets another, in meters (8000 for 8 km), up to 80000 (80 km), and narrows an area to a circle around its center.`),
        surface,
      );
      assert.doesNotMatch(text, /\b80?000 meters\b/, surface);
    }
  });

  // No guide says it: the offers text does, where offers are missing.
  it("an offers answer says, where offers were cut, that they exist and how to see more for one hotel", () => {
    for (const surface of SURFACES) assert.doesNotMatch(renderGuide(surface, "main"), /bounded number of offers|Offers not shown still exist/, surface);
    assert.equal(renderText("{{arg:roomTypeIds}}", "cli"), "--room-type");
    assert.match(overMcp("offers-two-hotels-one-unavailable"), /^Limit: 2 more offers exist and aren't shown: .*\. A call for this hotel alone also lists every room type with an offer\.$/m);
    for (const [surface, how] of [["mcp", "call this hotel again with the ids of the room types wanted in roomTypeIds"], ["cli", "run this again with --room-type and the id of each room type wanted"]] as const) {
      const text = textOn(surface, "offers-one-hotel-room-types");
      assert.match(text, /^Limit: 2 more offers exist and aren't shown: your [^\n]* is 3, and it can be up to 30\.$/m, surface);
      assert.ok(text.includes(`nothing can be ordered from it. To get a room type's offers, ${how}, up to ${LIMITS.offersRoomTypes}.`), surface);
    }
  });

  it("keeps what a condition names for this surface", () => {
    const text = "a{{#if cli}} b{{/if}}{{#if mcp claude-skill}} c{{/if}} d";
    assert.equal(renderText(text, "cli"), "a b d");
    assert.equal(renderText(text, "mcp"), "a c d");
    assert.equal(renderText(text, "claude-skill"), "a c d");
  });

  it("drops a condition's own lines, and nests", () => {
    const text = [
      "one",
      "{{#if claude-skill cli}}",
      "two",
      "  {{#if cli}}",
      "  three",
      "  {{/if}}",
      "{{/if}}",
      "four",
      "",
    ].join("\n");
    assert.equal(renderText(text, "cli"), "one\ntwo\n  three\nfour\n");
    assert.equal(renderText(text, "claude-skill"), "one\ntwo\nfour\n");
    assert.equal(renderText(text, "mcp"), "one\nfour\n");
  });

  it("throws on an unknown token, so a typo can't ship", () => {
    for (const text of [
      "{{tool:serch}}",
      // A hotel command is named with its group.
      "{{tool:search}}",
      "{{tool:book}}",
      "{{tool:guide}}",
      "{{tool:hotels}}",
      "{{tool:hotels whoami}}",
      "{{tool:hotels  search}}",
      "{{tool:hotels search extra}}",
      "{{arg:adutls}}",
      "{{limit:nigths}}",
      "{{km:radiusMetersDefalt}}",
      "{{suport}}",
      "{{ support }}",
      "{{tools:search}}",
      "{{support",
      "support}}",
    ]) {
      for (const surface of SURFACES) {
        assert.throws(() => renderText(text, surface), /guide/i, `${text} on ${surface}`);
      }
    }
  });

  it("throws on a tool the surface doesn't have", () => {
    assert.throws(() => renderText("{{tool:whoami}}", "mcp"), /guide/i);
    assert.throws(() => renderText("{{tool:login}}", "claude-skill"), /guide/i);
  });

  it("throws on a broken or unknown condition", () => {
    for (const text of [
      "{{#if cli}}a",
      "a{{/if}}",
      "{{#if cli}}{{#if mcp}}a{{/if}}",
      "{{#if}}a{{/if}}",
      "{{#if claude}}a{{/if}}",
    ]) {
      for (const surface of SURFACES) {
        assert.throws(() => renderText(text, surface), /guide/i, `${text} on ${surface}`);
      }
    }
  });

  it("checks a condition's tokens on every surface, shown or not", () => {
    assert.throws(() => renderText("{{#if cli}}{{tool:serch}}{{/if}}", "mcp"), /guide/i);
  });
});

describe("a client that signs nobody in", () => {
  it("gets no word of signing in, and otherwise the same guide", () => {
    const without = renderGuide("mcp", "main", { signIn: false });
    assert.doesNotMatch(without, /sign(?:ed)?[ -]in/i);
    assert.equal(
      without,
      renderGuide("mcp", "main").replace(
        "Sign-in happens only in the browser. Never ask the user to paste a token.\nIf a tool says the user isn't signed in, have them sign in to Fortrip in their app, then make the call again.\n\n",
        "",
      ),
    );
    assert.equal(renderGuide("mcp", "main", { signIn: true }), renderGuide("mcp", "main"));
  });
});

describe("a client not offered payment by token", () => {
  const MENTIONS = /pay_order|orders pay|shared payment token|by token|Pay one way only/i;

  it("gets MCP instructions that never name the pay tool, and are otherwise the same", () => {
    const full = renderGuide("mcp", "main");
    const without = renderGuide("mcp", "main", { tokenPay: false });
    assert.match(full, MENTIONS);
    assert.doesNotMatch(without, MENTIONS);
    // Only the phrase about paying by token is gone.
    assert.equal(without, full.replace(" or, by token, through `pay_order`", ""));
    // What is left still reads whole.
    assert.match(without, /payment happens only on the payment link\.$/m);
    assert.ok(without.length <= 1200, String(without.length));
  });

  it("is the default everywhere else: the option left out, or true, changes nothing", () => {
    for (const surface of ["mcp", "claude-skill", "cli"] as const) {
      for (const topic of ["main", "planning"] as const) {
        assert.equal(renderGuide(surface, topic, {}), renderGuide(surface, topic));
        assert.equal(renderGuide(surface, topic, { tokenPay: true }), renderGuide(surface, topic));
      }
    }
  });

  it("takes token-pay as a condition of its own, never mixed with surfaces", () => {
    assert.equal(renderText("a{{#if token-pay}} b{{/if}} c", "mcp"), "a b c");
    assert.equal(renderText("a{{#if token-pay}} b{{/if}} c", "mcp", { tokenPay: false }), "a c");
    assert.equal(renderText("{{#if mcp}}a{{#if token-pay}} b{{/if}}{{/if}}", "cli", { tokenPay: true }), "");
    assert.throws(() => renderText("{{#if mcp token-pay}}x{{/if}}", "mcp"), /guide surface/i);
  });

  it("gets a Claude skill that never names the pay tool, and is otherwise the same", () => {
    const full = renderGuide("claude-skill", "main");
    const without = renderGuide("claude-skill", "main", { tokenPay: false });
    assert.match(full, MENTIONS);
    assert.doesNotMatch(without, /pay_order|shared payment token|by token|Pay one way only|Link wallet|Paying without the link/i);
    // Gone: both ends of "pay one way only", the "by token" clause and the
    // "Paying without the link" section.
    const section = full.slice(full.indexOf("## Paying without the link"), full.indexOf("## Errors"));
    assert.match(section, /^## Paying without the link\n\n[\s\S]*A token pays one order only\.\n\n$/);
    assert.equal(
      without,
      full
        .replace("3. Then pay one way only: give the payment link", "3. Then give the payment link")
        .replace(", or pay without the link as below.", ".")
        .replace(" or, by token, through `fortrip:pay_order`", "")
        .replace(section, ""),
    );
    // What is left still reads whole.
    assert.match(without, /^3\. Then give the payment link exactly as shown \([^)]*\)\.$/m);
    assert.match(without, /payment happens only on the payment link\.\n\n## Errors\n/);
  });

  it("is refused on the CLI's surface: the CLI has the command whoever runs it", () => {
    assert.throws(() => renderGuide("cli", "main", { tokenPay: false }), /always has payment by token/);
    assert.throws(() => renderText("a", "cli", { tokenPay: false }), /always has payment by token/);
    // The planning guides have nothing about paying: they render the same either way.
    for (const surface of ["mcp", "claude-skill"] as const) {
      assert.equal(renderGuide(surface, "planning", { tokenPay: false }), renderGuide(surface, "planning"));
    }
  });
});

describe("an offer has no lifetime, and a cancellation time says whose it is", () => {
  it("the guide says in whose clock to give a cancellation time", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const text = flat(renderGuide(surface, "main"));
      assert.match(text, /Times are in UTC, and a hotel's deadline often in its own time too, in parentheses: give the user the time in their own time zone when you know it, and otherwise as the text gives it, saying whose time it is;/, surface);
    }
  });

  it("no text an agent reads gives an offer a lifetime", () => {
    for (const { surface, topic, label } of RENDERINGS) {
      assert.doesNotMatch(flat(renderGuide(surface, topic)), /about 30 minutes|offers? expires?|offer_expired/i, label);
    }
  });

  it("no guide names order_in_progress: what blocks a cancellation is order_not_cancellable's", () => {
    for (const { surface, topic, label } of RENDERINGS) {
      assert.doesNotMatch(flat(renderGuide(surface, topic)), /order_in_progress|still being created/, label);
    }
  });

  // What blocks it says whether waiting helps, in the error's own words.
  it("order_not_cancellable's text says what blocks the cancellation, and whether to read the order again", () => {
    const blocked = (surface: RenderSurface, status: string, blockedBy: string) =>
      errorOn(surface, "order_not_cancellable", 409, { orderId: "ord_BundAwaiting00000000", status, cancel: { blockedBy, penalty: null, refund: null, returnsCoupon: null }, items: [] }).split("\n")[1];
    for (const surface of ["mcp", "cli"] as const) {
      assert.equal(blocked(surface, "confirming", "order_status"), "What blocks it: it is still being confirmed by its supplier; read the order again when the user next asks, not in a loop.");
      assert.equal(blocked(surface, "cancelling", "order_status"), "What blocks it: a cancellation is already under way; read the order again when the user next asks.");
      assert.equal(blocked(surface, "awaiting_payment", "payment_in_progress"), "What blocks it: a payment is under way; read the order again shortly.");
      assert.equal(blocked(surface, "confirming", "payment_in_progress"), "What blocks it: a held payment is not charged yet while an item waits for its supplier, which can take up to a day; read the order again when the user next asks.");
      assert.equal(blocked(surface, "needs_attention", "payment_in_progress"), "What blocks it: a held payment is not charged yet while Fortrip looks into an item; read the order again when the user next asks.");
      assert.equal(blocked(surface, "confirmed", "service_ended"), `What blocks it: the service is over (for a hotel, from the day after check-out); for help, the user emails ${SUPPORT_EMAIL} with the order's reference.`);
    }
  });

  // What a list leaves out: the CLI skill's command table, in the tool
  // description's words; a model with the Claude skill reads the description.
  it("the CLI skill's command table and list_orders' description say what a list of orders leaves out", () => {
    assert.ok(
      renderGuide("cli", "main").split("\n").includes(
        "| `fortrip orders list` | The user's orders, newest first, including those made on the Fortrip website. Expired and closed orders older than 7 days are left out; `fortrip orders get` still returns them |",
      ),
    );
    assert.ok(descriptionOf("list_orders").endsWith("Expired and closed orders older than 7 days are left out; get_order still returns them."));
    for (const surface of SKILLS) assert.doesNotMatch(renderGuide(surface, "main"), /Ordering errors|Search errors are under Search/, surface);
  });

  it("not_found's text names the offer for a tool that takes one, and says an old one may no longer be kept", () => {
    for (const surface of ["mcp", "cli"] as const) {
      assert.ok(
        errorOn(surface, "not_found", 422, undefined, "create_order").includes(
          "\nUse an offerId an earlier answer showed, exactly as shown. An offer made days ago may no longer be kept: get offers again.",
        ),
        surface,
      );
    }
  });

  it("the planning guide says an offer can be ordered later, and what the order then answers", () => {
    for (const surface of SURFACES) {
      const create = renderText("{{tool:orders create}}", surface);
      assert.ok(
        flat(renderGuide(surface, "planning")).includes(
          `An offer can be ordered later too: \`${create}\` checks its price and terms again, and answers \`offer_changed\` with the new offer when they moved. If the request needs more hotels`,
        ),
        surface,
      );
    }
  });
});

describe("hotels and eSIMs", () => {
  it("names hotels and eSIMs while eSIMs are sold", () => {
    const text = renderGuide("mcp", "main", { tokenPay: false });
    assert.match(text, /^Fortrip books real hotel rooms and travel eSIMs\. /);
    for (const surface of SKILLS) {
      assert.match(renderGuide(surface, "main"), /^Fortrip: hotels and travel eSIMs, ordered together with one payment link\./m, surface);
    }
  });

  // Decision 48: each of these is said where the agent acts on it, and only there.
  it("says the rules of Decision 48 once", () => {
    assert.match(descriptionOf("create_order"), /Every offer goes in one call/);
    assert.doesNotMatch(inputOf("create_order").properties.items.description, /one call|every offer/i);
    assert.doesNotMatch(renderGuide("mcp", "main", { tokenPay: false }), /create_order` with every offer/);
    // Which eSIMs can be cancelled is each one's own, so the search says it, not the tool.
    assert.doesNotMatch(descriptionOf("search_esims"), /refund/i);
    assert.equal(count(overMcp("esim-search"), /refund/i), 1);
  });

  it("keeps the hotel-only lines while eSIMs are off", () => {
    const text = renderGuide("mcp", "main", { tokenPay: false, esim: false });
    assert.match(text, /^Fortrip books real hotel rooms\. /);
    assert.doesNotMatch(text, /eSIM/);
  });

  it("takes esim and no-esim as conditions of their own, never mixed with surfaces", () => {
    assert.equal(renderText("a{{#if esim}} b{{/if}}{{#if no-esim}} c{{/if}}", "mcp"), "a b");
    assert.equal(renderText("a{{#if esim}} b{{/if}}{{#if no-esim}} c{{/if}}", "mcp", { esim: false }), "a c");
    assert.throws(() => renderText("{{#if esim mcp}}x{{/if}}", "mcp"), /guide surface/i);
    assert.throws(() => renderText("{{#if no-esim cli}}x{{/if}}", "mcp"), /guide surface/i);
  });
});
