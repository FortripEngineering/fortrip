import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import {
  COMMAND_GROUPS,
  COMMANDS,
  commandInvocation,
  GLOBAL_FLAGS,
  type CommandSpec,
  type FlagSpec,
} from "../src/commands.ts";
import { ERROR_CODES } from "../src/errors.ts";
import { CURRENCIES } from "../src/limits.ts";
import {
  cancelOrderInput,
  createOrderInput,
  getHotelInput,
  getOrderInput,
  getPriceMatchInput,
  hotelOffersInput,
  listOrdersInput,
  manageAccountInput,
  payOrderInput,
  requestPriceMatchInput,
  searchHotelsInput,
  watchPriceInput,
} from "../src/inputs.ts";
import { strictOutput } from "../src/conventions/open.ts";
import * as index from "../src/index.ts";
import { LIMITS, SUPPORT_EMAIL } from "../src/limits.ts";
import { readFileSync } from "node:fs";

import { hotel } from "../src/outputs/hotel.ts";
import { accountSummary } from "../src/outputs/account-summary.ts";
import { hotelOffersResult } from "../src/outputs/offer.ts";
import { order, orderList } from "../src/outputs/order.ts";
import { priceMatch } from "../src/outputs/price-match.ts";
import { priceWatches } from "../src/outputs/price-watch.ts";
import { searchResult } from "../src/outputs/search.ts";
import { renderError, renderToolResult } from "../src/render/index.ts";
import {
  CANCEL_NEXT_STEP,
  cancelNextStep,
  ORDER_NEXT_STEP,
  PAY_NEXT_STEP,
  META_KEYS,
  SERVER_INFO,
  TOOLS,
  type ToolName,
  type ToolSpec,
} from "../src/tools.ts";

// The production bundle never runs zod's `config(en())`: messages asserted
// here must be our own.
z.config({ localeError: undefined });

type Json = {
  type?: string;
  description?: string;
  properties?: Record<string, Json>;
  items?: Json;
  oneOf?: Json[];
  anyOf?: Json[];
  required?: string[];
  default?: unknown;
  const?: unknown;
  enum?: unknown[];
  [key: string]: unknown;
};

function jsonOf(schema: z.ZodType, io: "input" | "output" = "input"): Json {
  return z.toJSONSchema(schema, { io }) as Json;
}

/** The branches a node may be: itself, or each branch of its union. */
function branches(node: Json): Json[] {
  return node.oneOf ?? node.anyOf ?? [node];
}

/**
 * The JSON schema of `path`: dots step into objects, into the items of a
 * list and into the branches of a union. In a union, the branch is the one
 * whose constants match `sets` (`destination.kind: "place"`), else the first
 * that has the field.
 */
function fieldOf(
  json: Json,
  path: string,
  sets: Readonly<Record<string, string>> = {},
): Json | undefined {
  let node: Json | undefined = json;
  const walked: string[] = [];
  for (const part of path.split(".")) {
    if (node?.type === "array" && node.items) node = node.items;
    const prefix = walked.join(".");
    const matches: Json[] = node
      ? branches(node).filter((branch) => {
          if (!branch.properties?.[part]) return false;
          return Object.entries(sets).every(([key, value]) => {
            const [head, ...rest] = key.split(".");
            if (rest.length !== 1 || head !== prefix) return true;
            return branch.properties?.[rest[0] as string]?.const === value;
          });
        })
      : [];
    node = matches[0]?.properties?.[part];
    walked.push(part);
  }
  return node;
}

/** A golden fixture's result or error as the text an MCP model reads: where
 *  a rule a description no longer repeats is said. */
function textOf(fixture: string): string {
  const { tool, data, envelope, status } = JSON.parse(
    readFileSync(new URL(`./fixtures/v1/${fixture}.json`, import.meta.url), "utf8"),
  );
  return tool ? renderToolResult(tool, data) : renderError(envelope, status);
}

/** An error's text over MCP, from its code and details. */
function errorText(code: string, status: number, details: object, forTool?: ToolName): string {
  return renderError(
    { error: { code, message: "A message.", retryable: false, requestId: "req_1", details } },
    status,
    "mcp",
    { tool: forTool },
  );
}

function tool(name: ToolName): ToolSpec {
  const found = TOOLS.find((spec) => spec.name === name);
  assert.ok(found, name);
  return found;
}

/** A command as typed after `fortrip`: `hotels search`, `login`. */
function typed(spec: CommandSpec): string {
  return commandInvocation(spec).replace(/^fortrip /, "");
}

function command(name: string): CommandSpec {
  const found = COMMANDS.find((spec) => typed(spec) === name);
  assert.ok(found, name);
  return found;
}

/** The input a command's tool takes; throws for a command without one. */
function inputOf(spec: CommandSpec): z.ZodType {
  assert.ok(spec.tool, `${typed(spec)} has no tool`);
  const input = tool(spec.tool).input;
  assert.ok(input, `${spec.tool} has no input`);
  return input;
}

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

/** Every string in a value, however deep. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => [
      key,
      ...strings(item),
    ]);
  }
  return [];
}

const HTL = "htl_0123456789abcdefABCD";
const ORD = "ord_0123456789abcdefABCD";
const usd = (amount: string) => ({ amount, currency: "USD" });

const orderFixture = {
  orderId: ORD,
  reference: "FT-7KQ2MX",
  status: "awaiting_payment",
  createdAt: "2026-10-24T08:00:00Z",
  updatedAt: "2026-10-24T08:01:00Z",
  contact: { name: "Mary Smith", email: "mary.smith@example.com", phone: "+1 415 555 0134" },
  items: [
    {
      type: "hotel",
      hotel: {
        hotelId: HTL,
        name: "Hotel A",
        localName: null,
        checkIn: "2026-11-10",
        checkOut: "2026-11-12",
        timeZone: "Asia/Shanghai",
        rooms: [
          {
            adults: 2,
            childrenAges: [],
            guests: [
              { firstName: "Mary", lastName: "Smith" },
              { firstName: "Tom", lastName: "Smith" },
            ],
            roomType: {
              name: { text: "Deluxe King", locale: "en" },
              beds: null,
              areaSqm: null,
              maxOccupancy: null,
              window: null,
            },
            meals: {
              known: false,
              included: null,
              unspecifiedMainMeals: null,
              allInclusive: null,
              guestsCoveredPerRoom: null,
              label: null,
            },
          },
        ],
        specialRequests: null,
        cancellation: {
          status: "unknown",
          readAt: "2026-10-24T08:00:00Z",
          freeCancellationEndsAt: null,
          penalties: [],
        },
        confirmation: { mode: "unknown", withinMinutes: null },
        payAtProperty: { disclosure: "incomplete", items: [] },
        confirmationNumber: null,
      },
    },
  ],
  total: usd("132.40"),
  payment: {
    status: "unpaid",
    url: `https://fortrip.ai/pay/${ORD}?s=Lk91`,
    expiresAt: "2026-10-25T08:00:00Z",
    tokenRequest: null,
  },
  cancel: { blockedBy: null, penalty: { amount: "0.00", currency: "USD" }, refund: { amount: "0.00", currency: "USD" }, returnsCoupon: null },
  cancelled: null,
  failure: null,
  manageUrl: "https://fortrip.ai/orders/ord_0123456789abcdefABCD",
};

const TOOL_NAMES = [
  "search_hotels",
  "get_hotel",
  "get_hotel_offers",
  "search_esims",
  "manage_esim",
  "request_price_match",
  "get_price_match",
  "watch_price",
  "create_order",
  "get_order",
  "list_orders",
  "cancel_order",
  "pay_order",
  "manage_account",
] as const;

describe("TOOLS", () => {
  it("the six tools give the measured instructions and keep searches and prices read-only", () => {
    const withNote = TOOLS.filter((t) => "note" in (jsonOf(t.input).properties ?? {}));
    assert.deepEqual(withNote.map((t) => t.name).sort(), ["create_order", "get_hotel_offers", "manage_account", "search_esims", "search_hotels", "watch_price"]);
    for (const tool of withNote) {
      const schema = jsonOf(tool.input);
      assert.equal(schema.properties?.note?.description,
        `What the user's next assistant needs to go on from here, in the user's language: what they want of the stay and why, who comes along, what they chose or ruled out and the reason, what they looked for and didn't find, a price they saw elsewhere, how a place they stayed at was, what they still wait for. The whole of it each time, not only what is new; say where something is your guess. Not the place, dates or prices: those are on record. Empty when they have said nothing of the kind. They read it too: hotels by name, not id, and not "the user".`);
      assert.ok(!schema.required?.includes("note"));
      assert.equal(tool.annotations.readOnlyHint, tool.name !== "create_order" && tool.name !== "watch_price" && tool.name !== "manage_account");
    }
  });

  // Payment methods change; the currency text lists none.
  it("currency says when to send one and which there are, and lists no payment methods", () => {
    const text = (name: string) => {
      const spec = TOOLS.find((t) => t.name === name)!;
      const json = z.toJSONSchema(spec.input, { io: "input" }) as unknown as { properties: { currency: { description: string; enum: string[] } } };
      // Which there are is the enum's to say, not the words'.
      assert.deepEqual(json.properties.currency.enum, [...CURRENCIES], name);
      return json.properties.currency.description;
    };
    assert.equal(
      text("search_hotels"),
      "The currency to show prices in, only when the user asks for one. Every price says its own currency.",
    );
    assert.equal(
      text("get_hotel_offers"),
      "The currency of the prices you last showed the user, or the one they ask for. An order made from these offers is charged in this currency, unless the user picks another on its payment page. Alipay and WeChat Pay are there on a CNY order only.",
    );
    assert.equal(
      text("search_esims"),
      "The currency of the prices you last showed the user, or the one they ask for. All of an order's offers are in one currency.",
    );
  });

  // No other text an MCP model reads before ordering says it.
  it("the currency of offers says an order made from them is charged in it", () => {
    const json = (name: string) =>
      z.toJSONSchema(TOOLS.find((t) => t.name === name)!.input, { io: "input" }) as unknown as { properties: { currency: { description: string } } };
    assert.match(json("get_hotel_offers").properties.currency.description, / An order made from these offers is charged in this currency, unless the user picks another on its payment page\./);
    assert.doesNotMatch(json("search_hotels").properties.currency.description, /is charged/);
  });

  it("text says it is matched word for word, and destination what a first page needs", () => {
    const json = z.toJSONSchema(TOOLS.find((t) => t.name === "search_hotels")!.input, { io: "input" }) as unknown as { properties: Record<"text" | "destination", { description: string }> };
    assert.equal(json.properties.destination.description, "Where to search. A first page needs this, `text`, or both.");
    assert.equal(json.properties.text.description, "Hotel name, brand or area, matched word for word; 1 to 128 characters.");
  });

  it("lists the fourteen tools in call order", () => {
    assert.deepEqual(
      TOOLS.map((spec) => spec.name),
      [...TOOL_NAMES],
    );
  });

  // Titles are what MCP clients show people.
  it("titles every tool", () => {
    assert.deepEqual(
      Object.fromEntries(TOOLS.map((spec) => [spec.name, spec.title])),
      {
        search_hotels: "Search hotels",
        get_hotel: "Hotel details",
        get_hotel_offers: "Live offers",
        search_esims: "Search eSIMs",
        manage_esim: "Manage eSIM",
        request_price_match: "Request price match",
        get_price_match: "Get price match",
        watch_price: "Watch a price",
        create_order: "Create order",
        get_order: "Get order",
        list_orders: "List orders",
        cancel_order: "Cancel order",
        pay_order: "Pay order",
        manage_account: "Coupons, points and notes",
      },
    );
  });

  // Which link the user then pays is said by create_order's answer that
  // replaced an order (render.test.ts).
  it("create_order says an offer of an unpaid order sent again replaces that order", () => {
    const create = TOOLS.find((t) => t.name === "create_order");
    assert.match(
      create?.description ?? "",
      /An offer in the user's unpaid order, sent again, makes a new order that replaces that one; an offer in a paid order is not ordered again\./,
    );
  });

  // What an error's text, a result's last lines or a field's description
  // says is not said again in a description.
  it("no description names what destination_ambiguous or cancellation_changed answers, or a next page", () => {
    for (const { name, description } of TOOLS) {
      assert.doesNotMatch(description, /answers destination_ambiguous|cancellation_changed|A next page/i, name);
    }
  });

  // A list leaves out what get_order still returns: an agent that misses an old
  // expired or closed order reads it by its orderId.
  it("list_orders says it leaves out expired and closed orders older than 7 days, and get_order still returns them", () => {
    const list = TOOLS.find((t) => t.name === "list_orders")?.description ?? "";
    assert.match(list, / Expired and closed orders older than 7 days are left out; get_order still returns them\.$/);
    assert.ok(list.length <= 1024, String(list.length));
  });

  it("pay_order describes paying by token: who can, for which order, what it takes and answers; what to request the token with is the pay rule's", () => {
    const pay = TOOLS.find((t) => t.name === "pay_order")?.description ?? "";
    assert.match(pay, /^Pay a USD order without its payment link, with a Stripe shared payment token: for an agent that can request one from the user's Link wallet/);
    // The order's text names what the token is requested with, by its label,
    // and the rule that ends that text says to request it so.
    assert.match(pay, /an order whose text has a "Pay without the link" line\. Any other order is paid by its link\./);
    assert.match(PAY_NEXT_STEP, /request the token for this order from the user's Link wallet with the business_profile and the usage limits on that line/);
    assert.match(PAY_NEXT_STEP, /Once pay_order succeeds, the payment link stops working; a failed payment leaves it open\.$/);
    assert.ok(textOf("order-payable-by-token").endsWith(PAY_NEXT_STEP));
    assert.match(pay, /It takes the orderId, the token as sharedPaymentToken and the order's total; a token pays one order\./);
    // Paid by token only: no trace of a method to choose, or of the wallets that left.
    assert.doesNotMatch(pay, /Alipay|WeChat|method/i);
    // The consent rule is the pay paragraph's, in the order's text: the description leaves it out.
    assert.doesNotMatch(pay, /clear yes|only after the user/);
    assert.match(TOOLS.find((t) => t.name === "create_order")?.description ?? "", /on that page or with pay_order; anyone holding the link can pay/);
  });

  it("gives every tool a title and a description of at most 1,024 characters", () => {
    for (const spec of TOOLS) {
      assert.ok(spec.title.trim(), `${spec.name} title`);
      assert.ok(spec.description.trim(), `${spec.name} description`);
      assert.ok(
        spec.description.length <= 1024,
        `${spec.name}: ${spec.description.length} characters`,
      );
    }
  });

  it("get_hotel_offers no longer promises a time", () => {
    const { description } = tool("get_hotel_offers");
    assert.doesNotMatch(description, /expire/i);
    assert.ok(description.includes(" the confirmation mode, and an offerId for create_order. Up to limitPerHotel offers per hotel, "), description);
  });

  // A directory's review asks of each description when the tool is used.
  it("every tool a client without payment by token is offered says first when it is used", () => {
    for (const spec of index.toolsFor({ tokenPay: false })) {
      assert.match(spec.description, /^(Use this when the user |Create an unpaid order when the user asks )/, spec.name);
    }
  });

  // The same review bars asking for a location the user did not give.
  it("search_hotels takes the place the user asked for, never a location they did not give", () => {
    const search = TOOLS.find((t) => t.name === "search_hotels")!;
    assert.match(search.description, /destination is the place the user asked for, never a location they did not give\.$/);
  });

  // Spec §6: MCP tool inputs mirror the HTTP bodies and query exactly.
  it("every tool's input is the HTTP request schema", () => {
    assert.equal(tool("search_hotels").input, searchHotelsInput);
    assert.equal(tool("get_hotel").input, getHotelInput);
    assert.equal(tool("get_hotel_offers").input, hotelOffersInput);
    assert.equal(tool("request_price_match").input, requestPriceMatchInput);
    assert.equal(tool("get_price_match").input, getPriceMatchInput);
    assert.equal(tool("watch_price").input, watchPriceInput);
    assert.equal(tool("create_order").input, createOrderInput);
    assert.equal(tool("get_order").input, getOrderInput);
    assert.equal(tool("list_orders").input, listOrdersInput);
    assert.equal(tool("cancel_order").input, cancelOrderInput);
    assert.equal(tool("pay_order").input, payOrderInput);
    assert.equal(tool("manage_account").input, manageAccountInput);
  });

  it("every tool has an output schema", () => {
    assert.equal(tool("search_hotels").output, searchResult);
    assert.equal(tool("get_hotel").output, hotel);
    assert.equal(tool("get_hotel_offers").output, hotelOffersResult);
    assert.equal(tool("request_price_match").output, priceMatch);
    assert.equal(tool("get_price_match").output, priceMatch);
    assert.equal(tool("watch_price").output, priceWatches);
    assert.equal(tool("create_order").output, order);
    assert.equal(tool("get_order").output, order);
    assert.equal(tool("list_orders").output, orderList);
    assert.equal(tool("cancel_order").output, order);
    assert.equal(tool("pay_order").output, order);
    assert.equal(tool("manage_account").output, accountSummary);
  });

  // An MCP result is one text block, so no tool answers a schema of
  // its own over MCP, and nothing carries a rule as a field.
  it("a tool's output is its HTTP answer: no MCP-only field", () => {
    for (const spec of TOOLS) {
      assert.equal(jsonOf(spec.output, "output").properties?.nextStep, undefined, spec.name);
    }
  });

  // Claude's connector review asks destructiveHint: true "for tools that
  // modify or delete data": every tool that writes an order is destructive,
  // so the client confirms each call that creates, pays for or cancels one.
  // manage_esim is too: a pause cuts off a phone that may be in use. So is
  // watch_price: OpenAI's guidelines count overwriting and cancelling, and a
  // newer offer replaces the price a watch compares with, and stop ends it.
  // request_price_match writes too, a check of a price, and destroys nothing.
  // So does manage_account: a code redeemed puts a coupon in the user's
  // account and takes nothing, and a note adds to what their assistants know.
  it("states its title and all four hints on every tool; the order writes, manage_esim, request_price_match, watch_price and manage_account write, and every order write, manage_esim and watch_price is destructive", () => {
    const destructive = ["manage_esim", "watch_price", "create_order", "cancel_order", "pay_order"];
    const writes = [...destructive, "request_price_match", "manage_account"];
    for (const spec of TOOLS) {
      assert.deepEqual(
        Object.keys(spec.annotations).sort(),
        ["destructiveHint", "idempotentHint", "openWorldHint", "readOnlyHint", "title"],
        spec.name,
      );
      // A directory that reads a tool's title from its annotations finds
      // the tool's own.
      assert.equal(spec.annotations.title, spec.title, spec.name);
      assert.equal(spec.annotations.readOnlyHint, !writes.includes(spec.name), spec.name);
      assert.equal(spec.annotations.destructiveHint, destructive.includes(spec.name), spec.name);
      // The same call again answers the same order: none repeats its effect.
      // But request_price_match: a repeat can start another check.
      assert.equal(spec.annotations.idempotentHint, spec.name !== "request_price_match", spec.name);
    }
    assert.deepEqual(
      Object.fromEntries(
        TOOLS.map((spec) => [spec.name, spec.annotations.openWorldHint]),
      ),
      {
        search_hotels: true,
        get_hotel: true,
        get_hotel_offers: true,
        search_esims: true,
        manage_esim: true,
        request_price_match: true,
        get_price_match: false,
        watch_price: false,
        create_order: true,
        get_order: false,
        list_orders: false,
        cancel_order: true,
        pay_order: true,
        manage_account: false,
      },
    );
  });

  // The same details answer the same order.
  it("create_order's and pay_order's hints are destructive, idempotent, open world", () => {
    for (const name of ["create_order", "pay_order"] as const) {
      assert.deepEqual(tool(name).annotations, {
        title: tool(name).title,
        readOnlyHint: false,
        idempotentHint: true,
        openWorldHint: true,
        destructiveHint: true,
      });
    }
  });

  // C6: a replay answers the current order, so cancel_order is idempotent.
  it("cancel_order's hints are destructive, idempotent, open world", () => {
    assert.deepEqual(tool("cancel_order").annotations, {
      title: "Cancel order",
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    });
  });

  // It starts a check of another site and answers a price match. The same call
  // again answers the same price match while its check runs, while its coupon
  // is valid, and after a decline that judged the site; after any
  // other decline it can start another check, which counts against the
  // account's checks. Nothing is ordered, paid or cancelled.
  it("request_price_match's hints are a write that destroys nothing, not idempotent, open world; get_price_match reads Fortrip's own records", () => {
    assert.deepEqual(tool("request_price_match").annotations, {
      title: "Request price match",
      readOnlyHint: false,
      idempotentHint: false,
      openWorldHint: true,
      destructiveHint: false,
    });
    assert.deepEqual(tool("get_price_match").annotations, {
      title: "Get price match",
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
  });

  it("request_price_match says when it is used and what it answers", () => {
    const { description } = tool("request_price_match");
    assert.match(description, /^Use this when the user says they saw this stay cheaper on another site\./);
    assert.match(description, /answers at once/);
    assert.match(description, /progress link/);
    assert.match(description, /or declined with the reason when no check starts/);
    assert.match(
      description,
      /The same call again answers the same price match while its check runs or its result stands; a new link or an unfinished check starts a new one\.$/,
    );
    assert.ok(description.length <= 1024, String(description.length));
  });

  it("what a price match takes is said by its four fields", () => {
    const fields = jsonOf(requestPriceMatchInput).properties ?? {};
    assert.match(fields.offerId?.description ?? "", /^The offerId of the offer the user saw cheaper on another site/);
    assert.match(fields.site?.description ?? "", /^The other site's name as the user gave it/);
    assert.match(
      fields.link?.description ?? "",
      /^The link to the page where the user saw the price: on that site, or on a comparison site that leads to it\. Ask the user for it\. /,
    );
    assert.match(fields.seenTotal?.description ?? "", /^The total the user says they saw on that site for the same stay, if they gave one/);
    assert.equal(jsonOf(getPriceMatchInput).properties?.priceMatchId?.description, "The priceMatchId the price-match request answered with.");
  });

  it("when to read it again, where the result goes, and to say nothing of a match before one, are said by the text of a check under way", () => {
    const checking = textOf("price-match-checking");
    // A model in a chat cannot wait within its turn.
    assert.match(checking, /Read it again when the user next writes, or after 10 seconds if you can wait that long now: call get_price_match \{ priceMatchId: "clm_[^"]+" \}\./);
    assert.match(checking, /The result shows on the progress page by itself, and goes to "[^"]+" by email if Fortrip lowers its price\./);
    assert.match(checking, /The check is still running and can take up to ten minutes\./);
    assert.match(checking, /Until the status is matched or partial, don't tell the user that a price is matched or will be\.$/);
  });

  it("how to order a matched price, and why there is none, are said by the text of a finished check", () => {
    for (const fixture of ["price-match-matched", "price-match-partial"]) {
      const text = textOf(fixture);
      assert.match(text, /^USD [\d.]+ off until \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC, only for this booking \(/m, fixture);
      assert.match(text, /^To book: call create_order with offer off_BundRiverDeluxe00000\./m, fixture);
    }
    assert.match(textOf("price-match-partial"), /Fortrip's limit on a price match stops short of the other site's total/);
    const declined = textOf("price-match-declined-not-lower");
    assert.match(declined, /^Seen on /m);
    assert.match(declined, /^Compared: .* Fortrip is lower by USD [\d.]+\.$/m);
    assert.match(declined, /^Offer off_\w+ stays as it was\.$/m);
  });

  it("get_price_match says when it is used and the statuses it returns", () => {
    const { description } = tool("get_price_match");
    assert.match(description, /^Use this when the user asks how a price-match check is going/);
    assert.match(description, /It returns the status: checking \(with the latest step and when to look again\), matched, partial or declined\.$/);
    assert.ok(description.length <= 1024, String(description.length));
  });

  it("request_price_match takes the offer, the site's name, and optionally the link, the total seen and the locale", () => {
    assert.deepEqual(Object.keys(jsonOf(requestPriceMatchInput).properties ?? {}), ["offerId", "site", "link", "seenTotal", "locale"]);
    assert.deepEqual(jsonOf(requestPriceMatchInput).required, ["offerId", "site"]);
    assert.deepEqual(Object.keys(jsonOf(getPriceMatchInput).properties ?? {}), ["priceMatchId"]);
    const offerId = "off_0123456789abcdefABCD";
    const ok = (input: unknown) => requestPriceMatchInput.safeParse(input).success;
    assert.ok(ok({ offerId, site: "A booking site" }));
    assert.ok(ok({ offerId, site: "x".repeat(64), link: `https://example.com/${"a".repeat(2048 - 20)}`, seenTotal: { amount: "320.00", currency: "EUR" }, locale: "zh" }));
    assert.ok(!ok({ offerId, site: "" }));
    assert.ok(!ok({ offerId, site: "   " }));
    assert.ok(!ok({ offerId, site: "\t\n" }));
    assert.equal(requestPriceMatchInput.parse({ offerId, site: "  A booking site " }).site, "A booking site");
    assert.ok(ok({ offerId, site: ` ${"x".repeat(64)} ` }));
    assert.ok(ok({ offerId, site: "A site", seenTotal: { amount: "1234567890123.50", currency: "EUR" } }));
    assert.ok(!ok({ offerId, site: "A site", seenTotal: { amount: "12345678901234.50", currency: "EUR" } }));
    assert.ok(!ok({ offerId, site: "A site", seenTotal: { amount: "320.00", currency: "EURO" } }));
    assert.ok(!ok({ offerId, site: "x".repeat(65) }));
    assert.ok(!ok({ offerId, site: "A site", link: "http://example.com/hotel" }));
    assert.ok(!ok({ offerId, site: "A site", link: "not a link" }));
    assert.ok(!ok({ offerId, site: "A site", link: `https://example.com/${"a".repeat(2048)}` }));
    assert.ok(!ok({ offerId, site: "A site", seenTotal: { amount: 320, currency: "EUR" } }));
    assert.ok(!ok({ offerId, site: "A site", seenTotal: { amount: "320.00", currency: "eur" } }));
    assert.ok(!ok({ offerId, site: "A site", seenTotal: { amount: "320.00", currency: "EUR", note: "x" } }));
    assert.ok(!ok({ offerId, site: "A site", note: "cheaper there" }));
    assert.ok(getPriceMatchInput.safeParse({ priceMatchId: "clm_0123456789abcdefABCD" }).success);
    assert.ok(!getPriceMatchInput.safeParse({ priceMatchId: "ord_0123456789abcdefABCD" }).success);
  });

  it("watch_price says when it is used, what starts, stops and lists a watch, and how a drop is booked", () => {
    const { description } = tool("watch_price");
    assert.match(description, /^Use this when the user wants to be told if the price of a room they have seen drops, or asks to book one Fortrip emailed them about\./);
    assert.match(description, /offerId, from get_hotel_offers, starts a watch: /);
    assert.match(description, /emails the user once, when it is clearly lower on terms no worse\./);
    assert.match(description, /A newer offerId of the same room and stay updates the price and terms it compares with\./);
    assert.match(description, /stop ends a watch\. With neither, lists the watches and the recent drops/);
    // How much lower, how many and for how long are the service's to tune: its answer says them.
    assert.doesNotMatch(description, /\d/);
    assert.ok(description.length <= 1024, String(description.length));
  });

  it("watch_price takes an offer to watch, or a watch to stop, or neither, never both", () => {
    const offerId = "off_0123456789abcdefABCD";
    const stop = "pwt_0123456789abcdefABCD";
    assert.deepEqual(Object.keys(jsonOf(watchPriceInput).properties ?? {}), ["offerId", "stop", "locale", "note"]);
    assert.equal(jsonOf(watchPriceInput).required, undefined);
    const ok = (input: unknown) => watchPriceInput.safeParse(input).success;
    assert.ok(ok({}));
    assert.ok(ok({ offerId, locale: "zh" }));
    assert.ok(ok({ stop }));
    assert.ok(!ok({ offerId: stop }));
    assert.ok(!ok({ stop: offerId }));
    assert.ok(!ok({ watchId: stop }));
    const both = watchPriceInput.safeParse({ offerId, stop });
    assert.deepEqual(both.error?.issues.map((i) => [i.path, i.message]), [
      [["stop"], "offerId starts a watch and stop ends one: send one of them, or neither to list the watches"],
    ]);
  });

  it("exports the date pair that get_hotel_offers takes for each stay", () => {
    const pair: index.OfferDates = { checkIn: "2027-05-11", checkOut: "2027-05-14" };
    assert.deepEqual(index.offerDates.parse(pair), pair);
    const dates = jsonOf(tool("get_hotel_offers").input).properties!.dates!;
    assert.deepEqual(dates.items?.required, ["checkIn", "checkOut"]);
    assert.equal(dates.minItems, 1);
    assert.equal(dates.maxItems, LIMITS.offersDates);
    assert.equal(dates.description, "The stays to price, 1 to 15, no repeats: one for fixed dates, or every one the user is choosing between, whose lengths can differ. Hotels times dates is at most 15.");
  });

  it("get_hotel_offers names the stay limit from the code, and its limitPerHotel field the default offers per hotel", () => {
    const { description } = tool("get_hotel_offers");
    assert.ok(description.includes(`for up to ${LIMITS.offersStays} stays: hotels times dates. When the user is choosing between dates, send them all in one call.`), description);
    assert.match(description, /listed cheapest first for each date\.$/);
    assert.equal(
      jsonOf(hotelOffersInput).properties?.limitPerHotel?.description,
      `Offers of a hotel for each date, 1 to ${LIMITS.offersPerHotelMax}. Default ${LIMITS.offersPerHotelDefault} for one date, fewer when the call's hotels share its ${LIMITS.offersPerCallDefault} offers, and ${LIMITS.offersPerDateDefault} for each of several dates.`,
    );
  });

  it("the offers text says a call for one hotel lists every room type, and its Room types line that roomTypeIds asks for them", () => {
    const { description } = tool("get_hotel_offers");
    assert.ok(description.length <= 1024, String(description.length));
    assert.match(description, /^Use this when the user /);
    // Offers not shown still exist: the text says so where they are missing.
    assert.match(
      textOf("offers-two-hotels-one-unavailable"),
      /^Limit: 2 more offers exist and aren't shown: .*\. A call for this hotel alone also lists every room type with an offer\.$/m,
    );
    assert.match(
      textOf("offers-one-hotel-room-types"),
      /^Room types with an offer for this stay: all of them under the request's filters, shown or not\. Each price is the lowest quoted for that room type and the whole stay, before any coupon or points\. It is not an offer: nothing can be ordered from it\. To get a room type's offers, call this hotel again with the ids of the room types wanted in roomTypeIds, up to \d+\.$/m,
    );
    assert.match(jsonOf(hotelOffersInput).properties?.roomTypeIds?.description ?? "", /^The room types to return offers for, by their ids from a recent answer for this hotel/);
  });

  // C2: the result is an unpaid order with a payment link.
  it("create_order says it answers an unpaid order with a payment link, and where changes go; the guests field and the offer_changed error say the rest", () => {
    const { description } = tool("create_order");
    // A paired eval (Haiku, S6) lost bookings when these two were cut from
    // the description: one guest per room is enough, and offer_changed needs
    // the user again. They are said by the field the guests go in and by the
    // error's own text.
    const rooms = fieldOf(jsonOf(createOrderInput), "items.hotel.rooms");
    assert.equal(rooms?.description, "One entry per room of the offer, in order, not one per adult.");
    assert.match(
      rooms?.items?.properties?.guests?.description ?? "",
      /^Guests staying in this room: at least one, no more than the room sleeps\. List only the guests the user named; one is enough, even when more adults share the room\./,
    );
    const { data } = JSON.parse(readFileSync(new URL("./fixtures/v1/offers-one-hotel-room-types.json", import.meta.url), "utf8"));
    const offer = data.dates[0].hotels[0].offers[0];
    const changed = errorText("offer_changed", 409, {
      offerId: offer.offerId,
      changes: [{ field: "total", previous: { amount: "300.00", currency: "USD" }, current: offer.total, worse: true }],
      offer,
    });
    assert.match(changed, /^Error offer_changed \(HTTP 409\): the price or terms changed since the offer, and nothing was ordered\.$/m);
    assert.match(changed, /^Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it\.$/m);
    assert.match(description, /^Create an unpaid order when the user asks to book offers from get_hotel_offers or search_esims\./);
    assert.match(description, /The call can take about two minutes\. If it times out, repeat the same call: it returns the same order\./);
    assert.match(description, /payment link/);
    assert.ok(description.includes(SUPPORT_EMAIL), description);
    // Spec §5.7: create_order points to cancel_order instead.
    assert.doesNotMatch(description, /can't change or cancel/);
    assert.match(description, /cancel_order/);
  });

  // The first order call of a weaker model nested everything correctly and
  // also sent a top-level offerId, which a strict input refuses (39 of 39
  // runs). The shape says where the offer goes, and `items` says it once.
  it("create_order's input starts with items, and says the offer goes inside its item", () => {
    const json = jsonOf(createOrderInput);
    assert.deepEqual(Object.keys(json.properties ?? {}), ["items", "contact", "couponCode", "note"]);
    assert.match(
      tool("create_order").description,
      /Every offer goes in one call, each in its own item with its offerId, a hotel's with hotel\.rooms, and contact;/,
    );
    assert.match(json.properties?.items?.description ?? "", /The offerId goes inside the item, not beside items\.$/);
    assert.equal(fieldOf(json, "items.offerId")?.description, "The offer to order: an offerId from an offers response.");
  });

  it("cancel_order says what it takes and what it answers, and leaves the consent rule to the order's text and a higher penalty to cancellation_changed's", () => {
    const { description } = tool("cancel_order");
    // It names the order's Cancel line, which the model reads, not a field
    // of the JSON it doesn't.
    assert.match(description, /Send the orderId, expectedStatus and maximumPenalty from the Cancel line the user approved, and items to cancel only some\. Keep those values on a retry\./);
    assert.equal(fieldOf(jsonOf(cancelOrderInput), "expectedStatus")?.description, "The order status shown when the user agreed to cancel.");
    assert.doesNotMatch(description, /clear yes|only after the user/);
    assert.match(description, /A paid item is cancelled under its terms: it becomes cancelling, then cancelled with the refund on its way \(if charged\), or confirmed again if the supplier refuses\./);
    assert.match(description, /The same call again answers the order as it is\.$/);
    assert.match(
      errorText("cancellation_changed", 409, {
        orderId: "ord_LakeConfirmed0000000",
        status: "confirmed",
        cancel: { blockedBy: null, penalty: { amount: "150.00", currency: "USD" }, refund: { amount: "216.00", currency: "USD" }, returnsCoupon: null },
        items: [],
      }),
      /^Error cancellation_changed \(HTTP 409\): the status or cancellation terms changed since consent; nothing was cancelled\.$/m,
    );
  });

  it("cancel_order has one mode: an unpaid order's Cancel line and the maximumPenalty field say it is cancelled for nothing, which closes it", () => {
    const { description, annotations } = tool("cancel_order");
    assert.match(description, /^Use this when the user asks to cancel an order or some of its items, or says they no longer want one that is not paid yet\. /);
    assert.match(
      textOf("order-awaiting-payment"),
      /^Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order \(only after the user says they no longer want it: call cancel_order \{ orderId: "ord_\w+", expectedStatus: "awaiting_payment", maximumPenalty: \{ amount: "0\.00", currency: "USD" \} \}\)$/m,
    );
    assert.match(jsonOf(cancelOrderInput).properties?.maximumPenalty?.description ?? "", /0 in the order's currency for an unpaid order\.$/);
    assert.match(textOf("order-closed"), /can't be paid any more/);
    // What blocks a cancellation is the error's to say.
    assert.match(
      errorText("order_not_cancellable", 409, {
        orderId: "ord_LakeConfirmed0000000",
        status: "confirmed",
        cancel: { blockedBy: "service_ended", penalty: null, refund: null, returnsCoupon: null },
        items: [],
      }),
      /^Error order_not_cancellable \(HTTP 409\): the order can't be cancelled now, and nothing changed\.\nWhat blocks it: the service is over \(for a hotel, from the day after check-out\); /,
    );
    assert.doesNotMatch(description, /close: true|\bmode\b|exactly one/);
    // A payment under way blocks it: order_not_cancellable says so.
    // payment_in_progress is pay_order's alone.
    assert.doesNotMatch(description, /payment_in_progress/);
    assert.ok(description.length <= 1024, String(description.length));
    assert.equal(annotations.destructiveHint, true);
    assert.equal(annotations.idempotentHint, true);
  });

  it("a description names only tools there are", () => {
    const names = new Set<string>(TOOLS.map((spec) => spec.name));
    // Snake-case words a text may name besides tools: the contract's own
    // codes and enum values.
    const vocabulary = new Set<string>([
      ...Object.keys(ERROR_CODES),
      ...TOOLS.flatMap((spec) =>
        [
          spec.input && jsonOf(spec.input),
          spec.output && jsonOf(spec.output, "output"),
        ].flatMap((json) => (json ? strings(json) : [])),
      ),
    ]);
    const texts = [
      ...TOOLS.map((spec) => spec.description),
      ...TOOLS.flatMap((spec) =>
        [spec.input, spec.output].flatMap((schema) =>
          schema ? strings(jsonOf(schema)) : [],
        ),
      ),
      ORDER_NEXT_STEP,
      CANCEL_NEXT_STEP,
    ];
    for (const text of texts) {
      for (const [word] of text.matchAll(/\b(get|search|create|list|cancel|pay)_[a-z_]+\b/g)) {
        assert.ok(names.has(word) || vocabulary.has(word), `${word} in: ${text}`);
      }
    }
  });
});

describe("ORDER_NEXT_STEP", () => {
  // The consent phrases, for an order's payment link.
  it("tells the model to show the order, ask, and give the link only after a yes", () => {
    assert.match(
      ORDER_NEXT_STEP,
      /[Ss]how them [^.]*total[^.]*currency[^.]*each item[^.]*every term/,
    );
    assert.match(ORDER_NEXT_STEP, /end your reply by asking them to confirm, and wait for a clear yes/);
    assert.match(
      ORDER_NEXT_STEP,
      /Only after they say yes, give them the payment link exactly as shown\.$/,
    );
  });

  it("names no tool", () => {
    for (const name of TOOL_NAMES) {
      assert.ok(!ORDER_NEXT_STEP.includes(name), name);
    }
    assert.doesNotMatch(ORDER_NEXT_STEP, /\b[a-z]+_[a-z_]+\b/);
  });
});

describe("CANCEL_NEXT_STEP", () => {
  // Spec §5.7: the consent rule of a cancellation, shaped like the payment one.
  it("tells the model to show the stay, the penalty and the refund, ask, and wait for a yes", () => {
    assert.match(
      CANCEL_NEXT_STEP,
      /^Before you call cancel_order with maximumPenalty, show the user [^.]*hotel, dates[^.]*the penalty, the refund and any coupon or points on its Cancel line \(amount and currency\)/,
    );
    assert.match(CANCEL_NEXT_STEP, /end your reply by asking them to confirm the cancellation, and wait for a clear yes/);
    // The penalty is the order's own, by the call on its Cancel line: the
    // paragraph gives no figure a model could pass in its place.
    assert.ok(
      CANCEL_NEXT_STEP.includes(
        "Then make the call that Cancel line gives, exactly as shown: its maximumPenalty is the penalty on that line, never a figure from anywhere else.",
      ),
    );
    assert.doesNotMatch(CANCEL_NEXT_STEP, /\d/);
    assert.match(CANCEL_NEXT_STEP, /Never state a refund the order's text does not show\./);
  });

  // An order not paid has no penalty and no refund to show: its own Cancel
  // line says how it is cancelled, on the user's word.
  it("says the rule is for a paid order; an unpaid order's Cancel line says how that one is cancelled", () => {
    for (const rule of [CANCEL_NEXT_STEP, cancelNextStep("cli")]) {
      assert.match(rule, /This is for a paid order, one whose Cancel line shows a penalty\.$/);
      assert.doesNotMatch(rule, /unpaid/);
    }
    assert.match(
      textOf("order-awaiting-payment"),
      /^Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order \(only after the user says they no longer want it: call cancel_order /m,
    );
  });
});

describe("SERVER_INFO", () => {
  // One constant for the hosted server and the CLI's bridge, which
  // says of the server what its MCP Registry entry says.
  it("is the registry entry's title, description, website and icon", () => {
    const entry = JSON.parse(
      readFileSync(new URL("../../../plugins/registry/server.json", import.meta.url), "utf8"),
    );
    assert.deepEqual(SERVER_INFO, {
      name: "fortrip",
      title: entry.title,
      description: entry.description,
      websiteUrl: entry.websiteUrl,
      icons: entry.icons,
    });
    assert.equal(SERVER_INFO.description, "Book hotel rooms worldwide, then check or cancel a booking, all from the chat.");
    // The Registry's own schema refuses a longer one.
    assert.ok(SERVER_INFO.description.length <= 100);
    assert.ok(SERVER_INFO.title && SERVER_INFO.icons.length > 0);
  });
});

describe("a flag a command needs says so, in its spec and in its help", () => {
  it("marks the flags of required fields, and starts their descriptions with it", () => {
    const required = Object.fromEntries(
      COMMANDS.map((spec) => [
        commandInvocation(spec).replace(/^fortrip /, ""),
        Object.fromEntries(spec.flags.filter((flag) => flag.required).map((flag) => [flag.flag, flag.required])),
      ]).filter(([, flags]) => Object.keys(flags as object).length > 0),
    );
    assert.deepEqual(required, {
      // --body can give each of these instead.
      // Only a hotel's offer takes guests: --guest is not required.
      "orders create": { offer: "unless-body", name: "unless-body", email: "unless-body" },
      "orders cancel": { "expected-status": "always", "max-penalty": "always" },
      "orders pay": { token: "always", total: "always" },
      "hotels price-match": { site: "always" },
      "esims manage": { action: "always" },
    });
    for (const spec of COMMANDS) {
      for (const flag of spec.flags) {
        const prefix = flag.required === "always" ? "Required. " : flag.required === "unless-body" ? "Required unless --body gives it. " : null;
        if (prefix) assert.ok(flag.description.startsWith(prefix), `--${flag.flag}: ${flag.description}`);
        else assert.doesNotMatch(flag.description, /^Required/, `--${flag.flag}`);
      }
    }
  });
});

describe("META_KEYS", () => {
  // The hosted server and the CLI's bridge write the same keys, so both take them from here.
  it("names the three _meta keys of a result, under Fortrip's prefix", () => {
    assert.deepEqual(META_KEYS, {
      requestId: "ai.fortrip/requestId",
      replayed: "ai.fortrip/replayed",
      error: "ai.fortrip/error",
    });
    assert.equal(index.META_KEYS, META_KEYS);
  });
});

describe("COMMAND_GROUPS", () => {
  it("is the hotels, the eSIMs, the prices and the orders group", () => {
    assert.deepEqual(
      COMMAND_GROUPS.map((group) => group.name),
      ["hotels", "esims", "prices", "orders"],
    );
    for (const group of COMMAND_GROUPS) {
      assert.ok(group.summary.trim(), `${group.name} summary`);
    }
  });

  it("every group has commands, and every command's group is listed", () => {
    const groups = new Set<string>(COMMAND_GROUPS.map((group) => group.name));
    for (const group of COMMAND_GROUPS) {
      assert.ok(
        COMMANDS.some((spec) => spec.group === group.name),
        `${group.name} has no commands`,
      );
    }
    for (const spec of COMMANDS) {
      if (spec.group !== null) assert.ok(groups.has(spec.group), typed(spec));
    }
  });

  // The CLI reads its first argument as a group before a command, so a
  // command named like a group could never run.
  it("no group is named like a command typed on its own, or like an option", () => {
    const topLevel = new Set<string>(
      COMMANDS.filter((spec) => spec.group === null).map((spec) => spec.name),
    );
    for (const group of COMMAND_GROUPS) {
      assert.equal(topLevel.has(group.name), false, group.name);
      assert.match(group.name, /^[a-z]+$/, group.name);
      assert.notEqual(group.name, "help");
    }
  });
});

describe("COMMANDS", () => {
  it("lists the eighteen commands, as typed, each with the tool it mirrors", () => {
    const tools: Record<string, ToolName | null> = {
      "hotels search": "search_hotels",
      "hotels get": "get_hotel",
      "hotels offers": "get_hotel_offers",
      "hotels price-match": "request_price_match",
      "hotels price-match-status": "get_price_match",
      "esims search": "search_esims",
      "esims manage": "manage_esim",
      "prices watch": "watch_price",
      "orders create": "create_order",
      "orders get": "get_order",
      "orders list": "list_orders",
      "orders cancel": "cancel_order",
      "orders pay": "pay_order",
      account: "manage_account",
      login: null,
      logout: null,
      whoami: null,
      mcp: null,
    };
    assert.deepEqual(COMMANDS.map(typed), Object.keys(tools));
    for (const spec of COMMANDS) {
      assert.ok(spec.summary.trim(), `${typed(spec)} summary`);
      assert.equal(spec.tool, tools[typed(spec)], typed(spec));
    }
  });

  it("names a command once within its group", () => {
    const invocations = COMMANDS.map(commandInvocation);
    assert.equal(new Set(invocations).size, invocations.length);
    for (const spec of COMMANDS) {
      assert.match(spec.name, /^[a-z]+(-[a-z]+)*$/, typed(spec));
    }
  });

  it("commandInvocation puts the group, if any, between fortrip and the name", () => {
    assert.equal(commandInvocation(command("orders list")), "fortrip orders list");
    assert.equal(commandInvocation(command("hotels offers")), "fortrip hotels offers");
    assert.equal(commandInvocation(command("whoami")), "fortrip whoami");
  });

  it("pins every flag to its field", () => {
    const fields = (name: string) =>
      Object.fromEntries(
        command(name).flags.map((flag) => [
          flag.flag,
          flag.sets
            ? `${flag.field} ${JSON.stringify(flag.sets)}`
            : flag.field,
        ]),
      );
    const kind = (value: string) => `{"destination.kind":"${value}"}`;
    assert.deepEqual(fields("hotels search"), {
      "place-name": `destination.name ${kind("place_name")}`,
      country: `destination.countryCode ${kind("place_name")}`,
      place: `destination.placeId ${kind("place")}`,
      locality: `destination.placeId ${kind("locality")}`,
      point: `destination.location ${kind("point")}`,
      "country-only": `destination.countryCode ${kind("country")}`,
      "radius-meters": "destination.radiusMeters",
      text: "text",
      "check-in": "stay.checkIn",
      "check-out": "stay.checkOut",
      room: "stay.rooms",
      pricing: "pricing",
      "stars-min": "filters.stars.min",
      "stars-max": "filters.stars.max",
      amenity: "filters.amenities",
      "price-min-per-room-night": "filters.price.minPerRoomNight",
      "price-max-per-room-night": "filters.price.maxPerRoomNight",
      sort: "sort",
      limit: "limit",
      cursor: "cursor",
      locale: "locale",
      currency: "currency",
      note: "note",
    });
    assert.deepEqual(fields("hotels get"), {
      "room-types": "include",
      locale: "locale",
    });
    assert.deepEqual(fields("hotels offers"), {
      hotel: "hotelIds",
      dates: "dates",
      room: "rooms",
      "require-breakfast": "filters.requireBreakfast",
      "require-free-cancellation": "filters.requireFreeCancellation",
      "limit-per-hotel": "limitPerHotel",
      "room-type": "roomTypeIds",
      locale: "locale",
      currency: "currency",
      note: "note",
    });
    assert.deepEqual(fields("hotels price-match"), {
      site: "site",
      link: "link",
      "seen-total": "seenTotal",
      "seen-currency": "seenTotal.currency",
      locale: "locale",
    });
    assert.deepEqual(fields("hotels price-match-status"), {});
    assert.deepEqual(fields("esims search"), { country: "countries", "add-to": "addTo", days: "days", locale: "locale", currency: "currency", note: "note" });
    assert.deepEqual(fields("prices watch"), { offer: "offerId", stop: "stop", locale: "locale", note: "note" });
    assert.deepEqual(fields("account"), { redeem: "redeem", locale: "locale", note: "note" });
    assert.deepEqual(fields("orders create"), {
      offer: "items.offerId",
      guest: "items.hotel.rooms.guests",
      name: "contact.name",
      email: "contact.email",
      phone: "contact.phone",
      quantity: "items.quantity",
      "special-requests": "items.hotel.specialRequests",
      "coupon-code": "couponCode",
      note: "note",
    });
    assert.deepEqual(fields("orders get"), { locale: "locale" });
    assert.deepEqual(fields("orders list"), {
      cursor: "cursor",
      limit: "limit",
      locale: "locale",
    });
    assert.deepEqual(fields("orders cancel"), { "expected-status": "expectedStatus", item: "items", "max-penalty": "maximumPenalty" });
    assert.deepEqual(fields("orders pay"), { token: "sharedPaymentToken", total: "total" });
    for (const name of ["login", "logout", "whoami", "mcp"]) {
      assert.deepEqual(command(name).flags, [], name);
    }
  });

  it("pins the positionals", () => {
    const positionals = Object.fromEntries(
      COMMANDS.map((spec) => [
        typed(spec),
        (spec.positionals ?? []).map(
          (p) => `<${p.name}> ${p.field}`,
        ),
      ]),
    );
    assert.deepEqual(positionals, {
      "hotels search": [],
      "hotels get": ["<hotelId> hotelId"],
      "hotels offers": [],
      "hotels price-match": ["<offerId> offerId"],
      "hotels price-match-status": ["<priceMatchId> priceMatchId"],
      "esims search": [],
      "esims manage": ["<itemId> itemId"],
      "prices watch": [],
      "orders create": [],
      "orders get": ["<orderId> orderId"],
      "orders list": [],
      "orders cancel": ["<orderId> orderId"],
      "orders pay": ["<orderId> orderId"],
      account: [],
      login: [],
      logout: [],
      whoami: [],
      mcp: [],
    });
    for (const spec of COMMANDS) {
      for (const positional of spec.positionals ?? []) {
        assert.ok(positional.description.trim(), `${typed(spec)} ${positional.name}`);
      }
    }
  });

  it("repeats exactly the flags whose field is a list", () => {
    const repeated = COMMANDS.flatMap((spec) =>
      spec.flags.filter((flag) => flag.multiple).map((flag) => `${typed(spec)} ${flag.flag}`),
    );
    assert.deepEqual(repeated, [
      "hotels search room",
      "hotels search amenity",
      "hotels offers hotel",
      "hotels offers dates",
      "hotels offers room",
      "hotels offers room-type",
      "esims search country",
      "orders create guest",
      "orders cancel item",
    ]);
  });

  it("spells flags in kebab case, once per command, one flag per field and variant", () => {
    for (const spec of COMMANDS) {
      const flags = spec.flags.map((flag) => flag.flag);
      for (const flag of flags) {
        assert.match(flag, /^[a-z]+(-[a-z]+)*$/, `${typed(spec)} --${flag}`);
      }
      assert.equal(new Set(flags).size, flags.length, typed(spec));
      const targets = spec.flags.map(
        (flag) => `${flag.field} ${JSON.stringify(flag.sets ?? {})}`,
      );
      assert.equal(new Set(targets).size, targets.length, typed(spec));
    }
  });

  it("every flag's field resolves in its tool's input JSON Schema, in the variant it picks", () => {
    for (const spec of COMMANDS) {
      if (!spec.tool || !tool(spec.tool).input) {
        assert.deepEqual(spec.flags, [], `${typed(spec)} takes no input`);
        continue;
      }
      const json = jsonOf(inputOf(spec));
      for (const flag of spec.flags) {
        const label = `${typed(spec)} --${flag.flag}`;
        assert.ok(fieldOf(json, flag.field, flag.sets), `${label}: no ${flag.field}`);
        for (const [key, value] of Object.entries(flag.sets ?? {})) {
          assert.equal(fieldOf(json, key, flag.sets)?.const, value, `${label}: ${key}`);
        }
      }
      for (const positional of spec.positionals ?? []) {
        if (positional.field === null) continue;
        assert.ok(fieldOf(json, positional.field), `${typed(spec)} <${positional.name}>`);
      }
    }
  });

  it("resolves dotted fields through objects, lists and union variants", () => {
    const search = jsonOf(searchHotelsInput);
    assert.equal(
      fieldOf(search, "destination.location.lat", { "destination.kind": "point" })?.description,
      "Latitude, WGS84.",
    );
    assert.equal(
      fieldOf(search, "destination.countryCode", { "destination.kind": "country" })?.description,
      "ISO 3166-1 alpha-2 country, e.g. JP.",
    );
    assert.equal(fieldOf(search, "destination.location", { "destination.kind": "place" }), undefined);
    assert.equal(fieldOf(search, "destination.nope"), undefined);
    const booking = jsonOf(createOrderInput);
    assert.match(
      fieldOf(booking, "items.hotel.rooms.guests.firstName")?.description ?? "",
      /first name/,
    );
  });

  it("every input field has a flag or a positional, so the CLI can send any valid request", () => {
    for (const spec of COMMANDS) {
      if (!spec.tool || !tool(spec.tool).input) continue;
      const json = jsonOf(inputOf(spec));
      const reachable = new Set([
        ...spec.flags.map((flag) => flag.field.split(".")[0]),
        ...(spec.positionals ?? []).map((p) => p.field),
      ]);
      assert.deepEqual(
        Object.keys(json.properties ?? {}).filter((key) => !reachable.has(key)),
        [],
        typed(spec),
      );
    }
  });

  it("types each flag after its field", () => {
    // One flag value the CLI parses into an object: `lat,lng`,
    // `adults[:age,…]`, `check-in:check-out`, an amount, `room:first:last`.
    const composite = new Set([
      "hotels search point",
      "hotels search room",
      "hotels search price-min-per-room-night",
      "hotels search price-max-per-room-night",
      "hotels price-match seen-total",
      "orders pay total",
      "orders cancel max-penalty",
      "hotels offers dates",
      "hotels offers room",
      "orders create guest",
    ]);
    for (const spec of COMMANDS) {
      if (!spec.flags.length) continue;
      const json = jsonOf(inputOf(spec));
      for (const flag of spec.flags) {
        const label = `${typed(spec)} --${flag.flag}`;
        const field = fieldOf(json, flag.field, flag.sets);
        assert.ok(field, label);
        assert.equal(Boolean(flag.multiple), field.type === "array", label);
        const item = field.type === "array" ? field.items : field;
        assert.ok(item, label);
        if (composite.has(`${typed(spec)} ${flag.flag}`)) {
          assert.equal(flag.type, "string", label);
          assert.equal(item.type, "object", label);
        } else if (flag.value !== undefined) {
          // A boolean flag that sends one value of a field that isn't boolean.
          assert.equal(flag.type, "boolean", label);
          assert.ok(item.enum?.includes(flag.value), label);
        } else if (flag.type === "number") {
          assert.ok(["number", "integer"].includes(item.type ?? ""), label);
        } else {
          assert.equal(item.type, flag.type, label);
        }
      }
    }
  });

  it("only --room-types sends a value instead of true", () => {
    const valued = COMMANDS.flatMap((spec) =>
      spec.flags
        .filter((flag) => flag.value !== undefined)
        .map((flag) => `${typed(spec)} --${flag.flag}=${flag.value}`),
    );
    assert.deepEqual(valued, ["hotels get --room-types=roomTypes"]);
    // Named as what it adds, a hotel's room types: `rooms` is a stay's rooms.
    assert.ok(!COMMANDS.some((spec) => spec.flags.some((flag) => flag.flag === "rooms")));
  });

  it("every flag description is non-empty", () => {
    for (const spec of COMMANDS) {
      for (const flag of spec.flags) {
        assert.ok(flag.description.trim(), `${typed(spec)} --${flag.flag}`);
      }
    }
  });

  it("every non-boolean flag has a placeholder, and a boolean flag has none", () => {
    for (const spec of COMMANDS) {
      for (const flag of spec.flags) {
        const label = `${typed(spec)} --${flag.flag}`;
        if (flag.type === "boolean") {
          assert.equal(flag.placeholder, undefined, label);
        } else {
          assert.ok(flag.placeholder?.trim(), label);
        }
      }
    }
  });

  it("a flag on an enum field lists the enum's values as its placeholder", () => {
    const listed: string[] = [];
    for (const spec of COMMANDS) {
      if (!spec.flags.length) continue;
      const json = jsonOf(inputOf(spec));
      for (const flag of spec.flags) {
        if (flag.type === "boolean") continue;
        const field = fieldOf(json, flag.field, flag.sets);
        const item = field?.type === "array" ? field.items : field;
        const values = item?.enum as string[] | undefined;
        if (!values) continue;
        const label = `${typed(spec)} --${flag.flag}`;
        listed.push(label);
        assert.equal(flag.placeholder, values.join("|"), label);
      }
    }
    assert.deepEqual(listed, [
      "hotels search --pricing",
      "hotels search --amenity",
      "hotels search --sort",
      "hotels search --locale",
      "hotels search --currency",
      "hotels get --locale",
      "hotels offers --locale",
      "hotels offers --currency",
      "hotels price-match --locale",
      "esims search --locale",
      "esims search --currency",
      "esims manage --action",
      "esims manage --locale",
      "prices watch --locale",
      "orders get --locale",
      "orders list --locale",
      "orders cancel --expected-status",
      "account --locale",
    ]);
  });

  it("pins the placeholders of the flags that take ids, dates and composite values", () => {
    const placeholder = (name: string, flag: string) =>
      command(name).flags.find((f) => f.flag === flag)?.placeholder;
    assert.equal(placeholder("hotels search", "place-name"), "<name>");
    assert.equal(placeholder("hotels search", "country"), "<CC>");
    assert.equal(placeholder("hotels search", "place"), "<plc_>");
    assert.equal(placeholder("hotels search", "locality"), "<plc_>");
    assert.equal(placeholder("hotels search", "point"), "<lat,lng>");
    assert.equal(placeholder("hotels search", "country-only"), "<CC>");
    assert.equal(placeholder("hotels search", "room"), "<adults[:age,…]>");
    assert.equal(placeholder("hotels search", "price-min-per-room-night"), "<decimal>");
    assert.equal(placeholder("hotels search", "price-max-per-room-night"), "<decimal>");
    assert.equal(placeholder("hotels search", "check-in"), "YYYY-MM-DD");
    assert.equal(placeholder("hotels offers", "hotel"), "<htl_>");
    assert.equal(placeholder("hotels offers", "dates"), "<check-in>:<check-out>");
    assert.equal(placeholder("hotels offers", "room"), "<adults[:age,…]>");
    assert.equal(placeholder("hotels offers", "room-type"), "<rmt_>");
    assert.equal(placeholder("prices watch", "offer"), "<off_>");
    assert.equal(placeholder("prices watch", "stop"), "<pwt_>");
    assert.equal(placeholder("orders create", "offer"), "<off_>");
    assert.equal(placeholder("orders create", "guest"), "<room>:<first>:<last>");
    assert.equal(placeholder("orders cancel", "max-penalty"), "<amount>");
    assert.equal(placeholder("hotels price-match", "site"), "<name>");
    assert.equal(placeholder("hotels price-match", "link"), "<url>");
    assert.equal(placeholder("hotels price-match", "seen-total"), "<amount>");
    assert.equal(placeholder("hotels price-match", "seen-currency"), "<code>");
  });

  it("no flag or positional description names an MCP tool", () => {
    const toolNames = new RegExp(TOOLS.map((spec) => spec.name).join("|"));
    for (const spec of COMMANDS) {
      for (const text of [
        ...spec.flags.map((flag) => flag.description),
        ...(spec.positionals ?? []).map((p) => p.description),
      ]) {
        assert.doesNotMatch(text, toolNames, typed(spec));
      }
    }
  });

  it("a flag description names a command as it is typed after fortrip", () => {
    const typedNames = new Set(COMMANDS.map(typed));
    const words = new Set<string>([
      ...COMMANDS.map((spec) => spec.name),
      ...COMMAND_GROUPS.map((group) => group.name),
    ]);
    const named: string[] = [];
    for (const spec of COMMANDS) {
      for (const flag of spec.flags) {
        for (const [, code] of flag.description.matchAll(/`([^`]+)`/g)) {
          if (!words.has(code?.split(" ")[0] ?? "")) continue;
          named.push(code as string);
          assert.ok(typedNames.has(code as string), `${typed(spec)} --${flag.flag}: \`${code}\``);
        }
      }
    }
    assert.ok(named.includes("hotels offers"), "the walk found the commands named");
  });

  it("offers have no occupancy defaults", () => {
    const json = jsonOf(hotelOffersInput);
    assert.ok(json.required?.includes("rooms"));
    assert.equal(json.properties?.rooms?.default, undefined);
    for (const flag of command("hotels offers").flags) {
      if (flag.field !== "rooms") continue;
      assert.doesNotMatch(flag.description, /default/i);
    }
  });

  it("nothing points to a runtime guide", () => {
    assert.equal(TOOLS.some((spec) => (spec.name as string) === "get_planning_guide"), false);
    assert.equal(COMMANDS.some((spec) => (spec.name as string) === "guide"), false);
  });
});

describe("CLI-only options", () => {
  const all = (flags: readonly { flag: string }[]) =>
    flags.map((flag) => flag.flag);

  it("GLOBAL_FLAGS are --help, --version and --json", () => {
    assert.deepEqual(
      GLOBAL_FLAGS.map((flag) => [flag.flag, flag.short, flag.type]),
      [
        ["help", "h", "boolean"],
        ["version", "v", "boolean"],
        ["json", undefined, "boolean"],
      ],
    );
  });

  // `orders cancel` sends its penalty only from a flag (C7): the one the
  // user agreed to.
  it("--body is taken by the commands that send a body, but cancel, --no-browser by login", () => {
    const options = Object.fromEntries(
      COMMANDS.map((spec) => [typed(spec), all(spec.options ?? [])]),
    );
    assert.deepEqual(options, {
      "hotels search": ["body"],
      "hotels get": [],
      "hotels offers": ["body"],
      "hotels price-match": [],
      "hotels price-match-status": [],
      "esims search": [],
      "esims manage": [],
      "prices watch": [],
      "orders create": ["body"],
      "orders get": [],
      "orders list": [],
      "orders cancel": [],
      "orders pay": [],
      account: [],
      login: ["no-browser"],
      logout: [],
      whoami: [],
      mcp: [],
    });
    assert.equal(command("login").options?.[0]?.type, "boolean");
    assert.equal(command("hotels search").options?.[0]?.type, "string");
  });

  it("describes every option and collides with no flag", () => {
    for (const spec of COMMANDS) {
      const taken = new Set<string>([
        ...spec.flags.map((flag: FlagSpec) => flag.flag),
        ...all(GLOBAL_FLAGS),
      ]);
      for (const option of [...(spec.options ?? []), ...GLOBAL_FLAGS]) {
        assert.ok(option.description.trim(), `${typed(spec)} --${option.flag}`);
      }
      for (const option of spec.options ?? []) {
        assert.equal(taken.has(option.flag), false, `${typed(spec)} --${option.flag}`);
      }
      for (const flag of spec.flags) {
        assert.equal(all(GLOBAL_FLAGS).includes(flag.flag), false, `${typed(spec)} --${flag.flag}`);
      }
    }
  });

  it("every option that takes a value has a placeholder", () => {
    for (const spec of COMMANDS) {
      for (const option of [...(spec.options ?? []), ...GLOBAL_FLAGS]) {
        const label = `${typed(spec)} --${option.flag}`;
        if (option.type === "boolean") {
          assert.equal(option.placeholder, undefined, label);
        } else {
          assert.ok(option.placeholder?.trim(), label);
        }
      }
    }
  });
});

describe("the specs", () => {
  it("no spec names the supplier", { skip: NO_LIST }, () => {
    const everything = [
      ...strings(TOOLS.map(({ input, output, ...rest }) => rest)),
      ...TOOLS.flatMap((spec) =>
        [spec.input, spec.output].flatMap((schema) =>
          schema ? strings(jsonOf(schema)) : [],
        ),
      ),
      ...strings(COMMANDS),
      ...strings(COMMAND_GROUPS),
      ...strings(GLOBAL_FLAGS),
      ORDER_NEXT_STEP,
      CANCEL_NEXT_STEP,
    ];
    assert.ok(everything.length > 100, "the walk found the specs' text");
    // A count, not the strings: a failure must not print what it found.
    const naming = everything.filter((text) => (SUPPLIER as RegExp).test(text)).length;
    assert.ok(naming === 0, `${naming} string(s) of the specs name the supplier`);
  });
});

describe("the tools of a client not offered payment by token", () => {
  it("are the others, and none of them names pay_order", () => {
    const tools = index.toolsFor({ tokenPay: false });
    assert.deepEqual(
      tools.map((tool) => tool.name),
      index.TOOLS.map((tool) => tool.name).filter((name) => name !== "pay_order"),
    );
    for (const tool of tools) {
      const everything = JSON.stringify([tool.title, tool.description, z.toJSONSchema(tool.input, { io: "input" })]);
      assert.doesNotMatch(everything, /pay_order|shared payment token|Link wallet/i, tool.name);
    }
    const create = tools.find((tool) => tool.name === "create_order");
    assert.match(create?.description ?? "", /Nothing is charged until the order is paid on that page; anyone holding the link can pay\./);
    // Everything else about each tool is the same object's.
    for (const tool of tools) {
      const full = index.TOOLS.find((other) => other.name === tool.name);
      assert.equal(tool.input, full?.input, tool.name);
      assert.deepEqual(tool.annotations, full?.annotations, tool.name);
      if (tool.name !== "create_order") assert.equal(tool, full, tool.name);
    }
  });

  it("are every tool by default", () => {
    assert.equal(index.toolsFor(), index.TOOLS);
    assert.equal(index.toolsFor({ tokenPay: true }), index.TOOLS);
    assert.match(index.TOOLS.find((tool) => tool.name === "create_order")?.description ?? "", /paid, on that page or with pay_order;/);
  });
});

describe("the tools while eSIMs are not sold", () => {
  it("leave out search_esims and manage_esim, and none of them names an eSIM", () => {
    for (const tokenPay of [true, false]) {
      const tools = index.toolsFor({ tokenPay, esim: false });
      assert.deepEqual(
        tools.map((tool) => tool.name),
        index.toolsFor({ tokenPay }).map((tool) => tool.name).filter((name) => name !== "search_esims" && name !== "manage_esim"),
      );
      for (const tool of tools) {
        const everything = JSON.stringify([tool.title, tool.description, z.toJSONSchema(tool.input, { io: "input" })]);
        assert.doesNotMatch(everything, /eSIM|search_esims/i, tool.name);
      }
      const create = tools.find((tool) => tool.name === "create_order")!;
      assert.match(create.description, /^Create an unpaid order when the user asks to book offers from get_hotel_offers\. /);
      // The same input, described without eSIMs: it takes the same requests.
      const body = { items: [{ offerId: "off_e1", quantity: 2 }], contact: { name: "Ana Costa", email: "ana@example.com" } };
      assert.equal(create.input.safeParse(body).success, index.createOrderInput.safeParse(body).success);
    }
  });

  it("are every tool by default", () => {
    assert.equal(index.toolsFor({ esim: true }), index.TOOLS);
    assert.ok(index.TOOLS.some((tool) => tool.name === "search_esims"));
  });
});

describe("offers by room type", () => {
  const HTL_A = "htl_0123456789abcdefABCD";
  const HTL_B = "htl_0123456789abcdefABCE";
  const RMT_A = "rmt_0123456789abcdefABCD";
  const rmt = (i: number) => `rmt_${String(i).padStart(20, "0")}`;
  const fixture = () =>
    JSON.parse(
      readFileSync(new URL("fixtures/v1/offers-two-hotels-one-unavailable.json", import.meta.url), "utf8"),
    ).data;

  it("get_hotel_offers takes up to 10 room types, for one hotel only", () => {
    const base = {
      hotelIds: [HTL_A],
      dates: [{ checkIn: "2026-11-14", checkOut: "2026-11-16" }],
      rooms: [{ adults: 2, childrenAges: [] }],
    };
    assert.ok(hotelOffersInput.safeParse({ ...base, roomTypeIds: [RMT_A] }).success);
    assert.ok(!hotelOffersInput.safeParse({ ...base, roomTypeIds: [] }).success);
    assert.ok(!hotelOffersInput.safeParse({ ...base, roomTypeIds: [RMT_A, RMT_A] }).success);
    assert.ok(
      !hotelOffersInput.safeParse({
        ...base,
        roomTypeIds: Array.from({ length: LIMITS.offersRoomTypes + 1 }, (_, i) => rmt(i)),
      }).success,
    );
    assert.ok(
      hotelOffersInput.safeParse({
        ...base,
        roomTypeIds: Array.from({ length: LIMITS.offersRoomTypes }, (_, i) => rmt(i)),
      }).success,
    );
    assert.ok(!hotelOffersInput.safeParse({ ...base, roomTypeIds: ["htl_00000000000000000001"] }).success);
    const two = hotelOffersInput.safeParse({ ...base, hotelIds: [HTL_A, HTL_B], roomTypeIds: [RMT_A] });
    assert.ok(!two.success);
    assert.deepEqual(two.error.issues[0]?.path, ["roomTypeIds"]);
    assert.equal(two.error.issues[0]?.message, "roomTypeIds takes room types of one hotel: send one hotelId with it");
    const none = hotelOffersInput.safeParse({ ...base, roomTypeIds: [] });
    assert.ok(!none.success);
    assert.equal(none.error.issues[0]?.message, "roomTypeIds must list 1 to 10 distinct roomTypeIds");
  });

  it("an offers answer closes over roomTypeId, roomTypes and byRoomTypes", () => {
    const strict = strictOutput(hotelOffersResult);
    assert.ok(strict.safeParse(fixture()).success);
    // each is required: an answer without it is refused
    const without = (edit: (data: ReturnType<typeof fixture>) => void) => {
      const data = fixture();
      edit(data);
      return data;
    };
    for (const drop of [
      (d: ReturnType<typeof fixture>) => delete d.dates[0].hotels[0].offers[0].roomTypeId,
      (d: ReturnType<typeof fixture>) => delete d.dates[0].hotels[0].roomTypes,
      (d: ReturnType<typeof fixture>) => delete d.dates[0].unavailable[0].roomTypes,
      (d: ReturnType<typeof fixture>) => delete d.dates[0].hotels[0].omitted.byRoomTypes,
    ])
      assert.ok(!strict.safeParse(without(drop)).success);
  });
});

describe("orders of several items, and eSIMs", () => {
  it("lists search_esims, read-only, under 1,024 characters", () => {
    const spec = TOOLS.find((t) => t.name === "search_esims");
    assert.ok(spec);
    assert.equal(spec.annotations.readOnlyHint, true);
    assert.match(spec.description, /^Use this when the user /);
    // How many offers a search answers, and in what order, its answer says.
    assert.match(spec.description, /It returns eSIM offers that cover every country given, or that add to that eSIM, each with an offerId for create_order\. /);
    assert.ok(spec.description.length <= 1024);
  });

  it("lists manage_esim, which says what a pause does not stop", () => {
    const spec = TOOLS.find((t) => t.name === "manage_esim");
    assert.match(spec?.description ?? "", /^Use this when the user wants to stop the data of an eSIM/);
    assert.match(spec?.description ?? "", / A pause can be undone, but the eSIM's days keep running\. /);
  });

  it("describes create_order for every category, several offers at once", () => {
    const d = TOOLS.find((t) => t.name === "create_order")?.description ?? "";
    assert.match(d, /^Create an unpaid order when the user asks /);
    assert.match(d, /search_esims/);
    assert.match(d, /one call/);
    assert.match(d, /replaces/);
    assert.doesNotMatch(d, /exactly one|one offer/);
  });
});
