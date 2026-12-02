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
import { LIMITS, SUPPORT_EMAIL } from "../src/limits.ts";
import { renderError, renderToolResult } from "../src/render/index.ts";
import {
  CANCEL_NEXT_STEP,
  ORDER_NEXT_STEP,
  PAY_NEXT_STEP,
  PRESENTATION_HINT,
  type ToolName,
  TOOLS,
} from "../src/tools.ts";

/** Tools the guide's fragments do not name yet: price match is taught by
 *  its tools' own descriptions and result text until the guide gets a line. */
const PRICE_MATCH_TOOLS = new Set<string>(["request_price_match", "get_price_match"]);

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

describe("renderGuide", () => {
  it("states how to present hotels in the Claude skill; MCP results carry PRESENTATION_HINT instead", () => {
    assert.match(renderGuide("claude-skill", "main"), /## Presenting hotels/);
    assert.doesNotMatch(renderGuide("mcp", "main"), /Presenting hotels/);
    assert.doesNotMatch(renderGuide("cli", "main"), /Presenting hotels/);
    // One rule, one text: the skill's section is the hint's.
    assert.ok(
      renderGuide("claude-skill", "main").includes(
        PRESENTATION_HINT.replace(/^Presentation: /, ""),
      ),
    );
    assert.match(PRESENTATION_HINT, /estimate per room-night/);
    assert.match(PRESENTATION_HINT, /Never invent photos, ratings, reviews, prices, terms or coordinates\.$/);
    assert.match(PRESENTATION_HINT, /whole stay for all rooms, in its currency/);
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
    "payment duration": /It can take about two minutes(?:: allow the command at least 3 minutes)?\. If it times out, (?:call|run) it again with the same token: it is never charged twice\./,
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

  for (const surface of SURFACES) {
    for (const [rule, pattern] of Object.entries(SETTLED)) {
      const times = surface === "mcp" && WITH_THE_TOOLS.has(rule) ? 0 : 1;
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
    // One party per call: the stay field of get_hotel_offers, and the error.
    assert.equal(inputOf("get_hotel_offers").properties.stay.description, "Dates and party. One party per call: every room must be the same.");
    assert.ok(errorOverMcp("stay_unsupported", 422, { reason: "mixed_occupancy" }).endsWith("Every room must have the same party: ask once per party."));
    // Offer changed: the error's text.
    const offer = JSON.parse(readFileSync(new URL("./fixtures/v1/offers-one-hotel-room-types.json", import.meta.url), "utf8")).data.hotels[0].offers[0];
    assert.ok(
      errorOverMcp("offer_changed", 409, {
        changes: [{ field: "total", previous: { amount: "300.00", currency: "USD" }, current: offer.total, worse: true }],
        offer,
      }).endsWith(
        "Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it.",
      ),
    );
    // Guest names: the fields.
    assert.match(tools, /in Latin letters as on the passport/);
    // A search's prices: the pricing field, and the legend of a search result.
    assert.match(tools, /`indicative` adds an indicative price per hotel and needs a stay/);
    assert.match(
      overMcp("search-shanghai-area"),
      /indicative prices per room-night for these dates: estimates from a price floor, not for this party, possibly a bed in a shared room, the price possibly read days ago; not bookable \(only offers are\)/,
    );
    // How long an order and a payment take: the two descriptions.
    assert.match(
      descriptionOf("create_order"),
      /It can take about two minutes\. If it times out, call it again with the same details: it returns the same order\./,
    );
    assert.match(
      tools,
      /It answers once the hotel has answered, usually with the order confirmed, otherwise confirming, or failed if the hotel refused, its payment released: tell the user the status it answers\. It can take about two minutes\. If it times out, call it again with the same token: it is never charged twice\./,
    );
  });

  it("price units: the total is the whole stay for all rooms, charged in the request's currency", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /the total is the whole stay for all rooms and is what is charged, in the request's `(--)?currency`/,
        surface,
      );
    }
  });

  it("no surface or topic mentions approx or 'in USD for offers'; the currency rule is stated once", () => {
    for (const { surface, topic } of RENDERINGS) {
      const text = flat(renderGuide(surface, topic));
      assert.doesNotMatch(text, /approx|in USD for offers|display-?currency/i, `${surface} ${topic}`);
    }
    for (const surface of SURFACES) {
      assert.equal(count(renderGuide(surface, "main"), /in the request's `(--)?currency`/), surface === "mcp" ? 0 : 1, surface);
    }
  });

  it("no surface or topic says the payment page may charge in the card's local currency", () => {
    for (const { surface, topic, label } of RENDERINGS) {
      assert.doesNotMatch(flat(renderGuide(surface, topic)), /local currency|Stripe's rate|Adaptive Pricing/i, label);
    }
  });

  it("search too broad: ask which locality unless one is named, pass it back by id, never by name", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /`search_too_broad`[^.]*localities[^.]*ask the user which[^.]*unless[^.]*already name[^.]*never by (its )?name/,
        surface,
      );
    }
    // Over MCP the error says it, above the localities it lists, and gives the form that passes one back: by its id.
    assert.ok(
      overMcp("error-search-too-broad-bali").includes(
        'Next: show the user these localities and ask which they prefer, unless their request already names one of them; then search again with destination { kind: "locality", placeId: "<id>" } and the same text, filters, stay and sort.',
      ),
    );
    for (const surface of SURFACES) {
      assert.match(
        flat(renderGuide(surface, "planning")),
        /too broad to price, show its localities and ask the user which they prefer, unless the request already names one of them/,
        surface,
      );
    }
  });

  it('"4 stars" leaves out 4.5 unless the user means exactly 4, in main and planning', () => {
    for (const { surface, topic, label } of RENDERINGS) {
      if (surface === "mcp" && topic === "main") continue;
      assert.match(
        flat(renderGuide(surface, topic)),
        /"4 stars" as [^.]*leaves out 4\.5: unless the user means exactly 4, use [^.]* or ask/,
        label,
      );
    }
  });

  it("offer changed: show every change and ask again", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /`offer_changed`.{0,300}?every change.{0,200}?ask (the user )?again/,
        surface,
      );
      // A price-match request answers it too, and is asked again, not ordered.
      assert.ok(
        flat(renderGuide(surface, "main")).includes(
          "if they still want it, order the new offer. A price-match request answers it too: show the changes, then request the price match on the new offer |",
        ),
        surface,
      );
    }
  });

  it("one party per call: one order per party", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /one party per call[^.]*order once per party/,
        surface,
      );
    }
  });

  it("guests: at least one per room, never invented", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.match(
        flat(renderGuide(surface, "main")),
        /at least one guest per room[^.]*never invent guests/,
        surface,
      );
    }
    // Over MCP the fields the rooms and the guests are given in say it.
    const rooms = inputOf("create_order").properties.items.items.properties.hotel.properties.rooms;
    assert.equal(rooms.description, "One entry per room of the offer, in order, not one per adult.");
    assert.match(rooms.items.properties.guests.description, /^Guests staying in this room: at least one, .* Never invent a guest\.$/);
  });

  it("destinations: a name needs its country, ambiguity means asking the user", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const text = flat(renderGuide(surface, "main"));
      assert.match(text, /`destination_ambiguous`[^.]*ask the user[^.]*never pick one yourself/, surface);
      // D9: the API never guesses a country, so neither does the agent.
      assert.match(text, /The country is required: ask the user when it isn't clear/, surface);
    }
    // Over MCP the error says the first, and the fields of a place by name the rest.
    assert.ok(
      overMcp("error-destination-ambiguous-suzhou").includes(
        'Ask the user which one (never pick one yourself), then search with destination { kind: "place", placeId: "<id>" }:',
      ),
    );
    const byName = inputOf("search_hotels").properties.destination.oneOf.find(
      (kind: { properties: { kind: { const: string } } }) => kind.properties.kind.const === "place_name",
    ).properties;
    assert.equal(byName.countryCode.description, "ISO 3166-1 alpha-2 country the place is in, e.g. JP. Ask the user when it is unclear.");
    assert.equal(
      byName.name.description,
      "The place name, in any language, e.g. Tokyo or 东京. It must match the place's name exactly: accents and periods count.",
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
          `Call \`${book}\` only for the offer the user picked`,
          "end that reply by asking the user to confirm, and wait for a clear yes",
          "give the payment link exactly as shown",
        ]) {
          assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), phrase);
        }
        assert.match(
          text,
          /[Ss]how (the user )?the order's total[^.]*currency[^.]*the stay[^.]*every term/,
        );
      });
    }

    it(`${surface} planning: the link only after the user confirms what book returned`, () => {
      const text = flat(renderGuide(surface, "planning"));
      for (const phrase of [
        `Call \`${book}\` only for the offer the user picked`,
        `give its payment link only after the user confirms the total, currency, stay and terms of the order \`${book}\` returned`,
      ]) {
        assert.ok(text.includes(phrase), phrase);
      }
    });
  }
});

describe("consent over MCP: the rules that end a result, and the tools' own words", () => {
  it("order only the offer the user asked to book; show the charge and terms, ask, wait, then give the link", () => {
    assert.match(descriptionOf("create_order"), /^Create an unpaid order when the user asks to book one offer from get_hotel_offers\./);
    assert.match(
      ORDER_NEXT_STEP,
      /^Before you give the user an order's payment link, show them its total and currency, the stay [^.]*, the contact [^.]*, any special requests and every term [^.]*, then end your reply by asking them to confirm, and wait for a clear yes\. Only after they say yes, give them the payment link exactly as shown\.$/,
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
      /An offer is ordered once: another order of the stay \(another party, or a corrected guest name or contact\) takes a new offer; when it replaces an unpaid order, tell the user to pay only the new link\./,
    );
    assert.ok(
      errorOverMcp("offer_already_ordered", 409, { orderId: "ord_BundAwaiting00000000" }).includes(
        "When a new order replaces an unpaid one, tell the user to pay only the new link: the earlier one expires unpaid.",
      ),
    );
  });

  it("cancel a paid order only after a yes to the penalty and the refund (the cancel rule), an unpaid one on the user's word (its own Cancel line)", () => {
    assert.match(
      CANCEL_NEXT_STEP,
      /^Before you call cancel_order with maximumPenalty, show the user the order's stay \(hotel, dates\) and the penalty and the refund on its Cancel line \(amount and currency\), then end your reply by asking them to confirm the cancellation, and wait for a clear yes\./,
    );
    assert.ok(overMcp("order-confirmed").endsWith(`\n\n${CANCEL_NEXT_STEP}`));
    assert.match(
      overMcp("order-awaiting-payment"),
      /^Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order \(only after the user says they no longer want it: call cancel_order /m,
    );
  });

  it("changes and a cancellation the tool can't make go to support, with the order's reference", () => {
    assert.ok(
      descriptionOf("create_order").endsWith(
        `For changes, or a cancellation cancel_order can't make, the user emails ${SUPPORT_EMAIL} with the order's reference.`,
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
      assert.match(text, /Show the user the stay[^.]*the penalty and the refund on the Cancel line \(amount and currency\)/);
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
      assert.match(text, /`cancellation_changed` means the penalty is now higher than the one the user agreed to, and nothing was cancelled: the error shows the order's Cancel line as it is now, so show the user the penalty and the refund on it and ask again\./);
      assert.match(text, /`order_not_cancellable` means nothing was cancelled, and says what blocks it\./);
    });
  }

  // A dated example goes stale, and a stay in the past is refused: dates are placeholders.
  it("no guide gives an example with a calendar date", () => {
    for (const surface of ["claude-skill", "cli", "mcp"] as const) {
      for (const topic of ["main", "planning"] as const) {
        assert.doesNotMatch(renderGuide(surface, topic), /--check-(?:in|out) \d|"check(?:In|Out)": "\d/, `${surface} ${topic}`);
      }
    }
    assert.match(renderGuide("cli", "main"), /--check-in YYYY-MM-DD/);
  });

  // The CLI never cancels without the penalty the user agreed to: without it, it sends nothing.
  it("the CLI guide says orders cancel without --max-penalty is refused, and where the command is", () => {
    assert.match(
      flat(renderGuide("cli", "main")),
      /Without `--max-penalty`, `fortrip orders cancel` is refused with exit 2 and nothing is sent: `fortrip orders get` shows the order's Cancel line, with the command to run\./,
    );
  });

  // An unpaid order is cancelled only on the user's word, by the call its own
  // Cancel line gives: the one call, its penalty 0.
  for (const surface of ["claude-skill", "cli"] as const) {
    it(`${surface} main: cancel an unpaid order only once the user says they no longer want it`, () => {
      const text = flat(renderGuide(surface, "main"));
      assert.ok(
        text.includes(
          `Cancel an unpaid order only once the user says they no longer want it: ${surface === "cli" ? "run the command" : "make the call"} its Cancel line gives, \`${renderText("{{tool:orders cancel}}", surface)}\` with \`${renderText("{{arg:maximumPenalty}}", surface)}\` 0.`,
        ),
        surface,
      );
      assert.doesNotMatch(text, /close: true|--close/);
      // As the order's first line then says it: the status is in words there.
      assert.match(text, /It then reads as not paid, and nothing is charged\./);
      // A payment under way is a blocker of order_not_cancellable, not a code of its own.
      assert.doesNotMatch(text, /payment_in_progress/);
    });
  }
});

describe("the MCP instructions", () => {
  const text = flat(renderGuide("mcp", "main"));

  it("carry the cross-tool rules", () => {
    for (const phrase of [
      "Call order: `search_hotels` → (optional) `get_hotel` → `get_hotel_offers` → `create_order`; after the user pays, `get_order`",
      "Never ask for, accept or pass on payment card details; payment happens only on the payment link or, by token, through `pay_order`.",
      "Follow the rules that end each result.",
      "Never ask the user to paste a token",
    ]) {
      assert.ok(text.includes(phrase), phrase);
    }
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
    assert.equal(bullets.length, 3);
    for (const bullet of bullets.slice(1)) assert.ok(skill.includes(bullet.slice(2)), bullet);
  });

  // The tools of the call order and the one that pays: the client lists the
  // others, each with its description.
  it("name the tools of the call order and pay_order, as the server does", () => {
    const named = [...text.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(([, name]) => name);
    assert.deepEqual(named, ["search_hotels", "get_hotel", "get_hotel_offers", "create_order", "get_order", "pay_order"]);
    for (const name of named) assert.ok(TOOLS.some((tool) => tool.name === name), name);
    assert.doesNotMatch(text, /fortrip:|fortrip hotels|fortrip orders|--room/);
  });

  it("state each of these once, and leave to the tools what they carry", () => {
    for (const pattern of [/\bget_order\b/]) {
      assert.equal(count(text, pattern), 1, String(pattern));
    }
    // A place's country is asked for where it is given: the field's description.
    for (const pattern of [/`offer_changed`/, /\bindicative\b/i, /`countryCode`/]) {
      assert.equal(count(text, pattern), 0, String(pattern));
    }
  });
});

describe("the Claude skill", () => {
  const main = renderGuide("claude-skill", "main");

  it("keeps the tools table and the payment-link sequence", () => {
    assert.match(main, /^\| Tool \| Returns \|$/m);
    for (const { name } of TOOLS) {
      if (PRICE_MATCH_TOOLS.has(name)) continue;
      assert.match(main, new RegExp(`^\\| \`fortrip:${name}\` \\|`, "m"), name);
    }
    assert.match(main, /^## Before giving the payment link$/m);
    assert.match(main, /^1\. Show the order's total/m);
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
      "wait as long as the error says",
      // Consent.
      "give the payment link exactly as shown",
      "the total is the whole stay for all rooms",
      "Never ask for, accept or pass on payment card details",
      "run it again with identical flags",
      // Errors and sign-in edge cases.
      'Exit 3 with `tokenSource: "FORTRIP_TOKEN"`',
      "The saved sign-in is kept until the user approves the new link",
      "allow the command at least 3 minutes",
      "can carry `warning`",
      // Sign-in, CLI options and support.
      "exits with code **3**",
      "`loginUrl`",
      "`userCode`",
      "Never ask the user to paste a token",
      "`--body",
      "`--json`",
      "`fortrip orders get`",
      "support@fortrip.ai",
    ]) {
      assert.ok(main.includes(phrase), phrase);
    }
  });

  it("names no API path, token or flag the CLI doesn't have", () => {
    for (const text of [main, planning]) {
      assert.doesNotMatch(text, /fortrip skill|fth_|\/api\//);
    }
    assert.doesNotMatch(main, /--rooms \d|--adults/);
  });

  it("the planning guide asks for confirmation of what book returned", () => {
    assert.ok(
      planning.includes(
        "give its payment link only after the user confirms the total, currency, stay and terms of the order `fortrip orders create` returned",
      ),
    );
    // The one-party rule lives in SKILL.md, which planning.md points back to.
    assert.ok(main.includes("Offers and orders take one party per call"));
    assert.ok(!planning.includes("Offers and orders take one party per call"));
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

  it("names only commands the CLI has, with their group", () => {
    const invocations = new Set(COMMANDS.map(commandInvocation));
    const groups = new Set<string>(COMMAND_GROUPS.map((group) => group.name));
    let named = 0;
    for (const text of [main, planning]) {
      for (const [, first, second] of text.matchAll(/`fortrip ([a-z]+)(?: ([a-z]+))?/g)) {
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
  for (const surface of ["claude-skill", "cli"] as const) {
    const main = renderGuide(surface, "main");
    const book = renderText("{{tool:orders create}}", surface);
    const order = renderText("{{tool:orders get}}", surface);

    it(`${surface}: the rules of the full guide`, () => {
      const text = flat(main);
      for (const pattern of [
        // Text matching (§7.5).
        /a typo such as "Shangahi" finds nothing/,
        /distinctive words/,
        // Stars (§7.7).
        /"4 stars" as [^.]*leaves out 4\.5/,
        // Amenities (§7.7).
        /"not listed" is not "absent"/,
        // Indicative versus offer prices (§7.9).
        /indicative[^.]*not bookable/,
        // A different party per room (§4).
        /`stay_unsupported`/,
        /`party_split_required`/,
        // Destinations (§7.2).
        /`destination_not_found`/,
        /\{ kind: "locality", placeId \}|--locality/,
        // After payment (§4).
        new RegExp(`check the order with \`${order}\``),
        // Purchases the protocol blocks (§10.1).
        /[Aa]nother order of the stay.{0,200}?get offers again.{0,200}?pay only the new link/,
        /`offer_already_ordered`.{0,200}?ordered once, even when its order failed, expired or was closed.{0,120}?get offers again/,
        /`ordering_paused`/,
      ]) {
        assert.match(text, pattern, String(pattern));
      }
      assert.ok(text.includes(`\`${book}\``));
    });

    it(`${surface}: the limits are the contract's`, () => {
      const text = flat(main);
      assert.ok(
        text.includes(
          `1–${LIMITS.rooms} rooms, 1–${LIMITS.adultsPerRoom} adults and 0–${LIMITS.childrenPerRoom} children (aged 0–${LIMITS.childAgeMax}) per room, 1–${LIMITS.nights} nights`,
        ),
      );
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

  // The tool description says it over MCP; a skill is read without one.
  it("the skills say an offers call is bounded, and how to see more for one hotel", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const text = renderGuide(surface, "main");
      const offers = renderText("{{tool:hotels offers}}", surface);
      const limit = renderText("{{arg:limitPerHotel}}", surface);
      const roomTypes = renderText("{{arg:roomTypeIds}}", surface);
      assert.equal(roomTypes, surface === "cli" ? "--room-type" : "roomTypeIds");
      assert.ok(
        text.includes(
          `\`${offers}\` shows a bounded number of offers: up to ${LIMITS.offersPerHotelDefault} per hotel, and fewer each when the call's hotels share its ${LIMITS.offersPerCallDefault} offers. Offers not shown still exist: don't conclude they don't. Each hotel says how many more a call for it alone would show. A call for one hotel alone also lists every room type that has an offer, each with its room type id and its lowest total: a "from" price, not an offer: nothing can be ordered from it. A call for several hotels has no room type list, so "not listed" there never means the hotel has no other room types. To see the offers of the room types the user wants, call that hotel alone again with \`${roomTypes}\` (up to ${LIMITS.offersRoomTypes} room types), by ids from a recent answer for the same hotel. A higher \`${limit}\`, up to ${LIMITS.offersPerHotelMax}, shows more offers in all.`,
        ),
        surface,
      );
    }
    // Not in the server instructions, which have a budget: over MCP the offers text says it, where offers are missing.
    assert.doesNotMatch(renderGuide("mcp", "main"), /bounded number of offers/);
    assert.match(overMcp("offers-two-hotels-one-unavailable"), /don't conclude they don't exist\. A call for this hotel alone also lists every room type with an offer\.$/m);
  });

  it("the CLI skill lists every exit code the CLI has, the one for an outdated CLI included", () => {
    const text = renderGuide("cli", "main");
    assert.match(text, /^\| 5 \| This version of the CLI is too old for Fortrip \(`client_outdated`\) \| Run the update command the error gives, then rerun the same command \|$/m);
    for (const code of [0, 1, 2, 3, 4, 5]) assert.match(text, new RegExp(`^\\| ${code} \\| `, "m"), String(code));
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
    // Gone: the tool's row, both ends of "pay one way only", the "by token"
    // clause and the "Paying without the link" section.
    const section = full.slice(full.indexOf("## Paying without the link"), full.indexOf("## After payment"));
    assert.match(section, /^## Paying without the link\n\n[\s\S]*A token pays one order only\.\n\n$/);
    assert.equal(
      without,
      full
        .replace("| `fortrip:pay_order` | Pays an order without its link, by a shared payment token from the user's wallet |\n", "")
        .replace("3. Then pay one way only: give the payment link", "3. Then give the payment link")
        .replace(", or pay without the link as below.", ".")
        .replace(" or, by token, through `fortrip:pay_order`", "")
        .replace(section, ""),
    );
    // What is left still reads whole.
    assert.match(without, /\| `fortrip:cancel_order` \|[^\n]*\n\nIn that text/);
    assert.match(without, /^3\. Then give the payment link exactly as shown \([^)]*\)\.$/m);
    assert.match(without, /payment happens only on the payment link\.\n\n## After payment\n/);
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

describe("an offer has no lifetime, and a cancellation time one clock", () => {
  it("the guide says in whose clock to give a cancellation time", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const text = flat(renderGuide(surface, "main"));
      assert.match(text, /Times are in UTC: give the user the time in their own time zone when you know it, and otherwise in UTC, saying so;/, surface);
      assert.doesNotMatch(text, /give the user the hotel's/, surface);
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
    for (const surface of ["claude-skill", "cli"] as const) {
      assert.ok(
        flat(renderGuide(surface, "main")).includes("`order_not_cancellable` means nothing was cancelled, and says what blocks it."),
        surface,
      );
    }
  });

  // What blocks it says whether waiting helps: the three that pass are
  // named by their words, as the order's Cancel line gives them.
  it("the errors table says which of order_not_cancellable's blockers pass by waiting", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const get = surface === "cli" ? "fortrip orders get" : "fortrip:get_order";
      assert.ok(
        renderGuide(surface, "main").split("\n").includes(
          `| \`order_not_cancellable\` | Nothing was cancelled: the error says what blocks it. Waiting helps only while the order is still being confirmed with the hotel, a cancellation of it is under way, or a payment of it is under way: read it again later with \`${get}\`. Anything else that blocks it doesn't pass by waiting |`,
        ),
        surface,
      );
    }
  });

  // The table holds a cancelling row as well as the ordering ones, and the
  // tool list says what a list leaves out, in the tool description's words.
  it("the errors table is headed for offers and orders, and the tool list says what list_orders leaves out", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const lines = renderGuide(surface, "main").split("\n");
      const [list, get] = surface === "cli" ? ["fortrip orders list", "fortrip orders get"] : ["fortrip:list_orders", "fortrip:get_order"];
      assert.ok(
        lines.includes(`| \`${list}\` | The user's orders, newest first, including those made on the Fortrip website. Expired and closed orders older than 7 days are left out; \`${get}\` still returns them |`),
        surface,
      );
      assert.ok(lines.some((line) => line.endsWith(" Search errors are under Search. Offer and order errors:")), surface);
      assert.doesNotMatch(lines.join("\n"), /Ordering errors/, surface);
    }
  });

  it("not_found names the offer too, and says an old one may no longer be kept", () => {
    for (const surface of ["claude-skill", "cli"] as const) {
      const lines = renderGuide(surface, "main").split("\n");
      assert.ok(
        lines.includes("- `not_found`: no such hotel, offer or order for this user. An offer made days ago may no longer be kept: get offers again."),
        surface,
      );
    }
  });

  it("the planning guide says an offer can be ordered later, and what the order then answers", () => {
    for (const surface of SURFACES) {
      const create = renderText("{{tool:orders create}}", surface);
      assert.ok(
        flat(renderGuide(surface, "planning")).includes(
          `takes about 15 seconds. An offer can be ordered later too: \`${create}\` checks its price and terms again, and answers \`offer_changed\` with the new offer when they moved. If the request needs more hotels`,
        ),
        surface,
      );
    }
  });
});
