import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  addIsoDateDays,
  COMMANDS,
  commandInvocation,
  type CommandSpec,
  LIMITS,
  type RenderedTool,
  renderToolResult,
  TOOLS,
} from "@fortrip/agent-contract";

import { parseCommand, parseOptions } from "../src/commands.ts";
import { CliError, EXIT } from "../src/errors.ts";

function isUsage(error: unknown): boolean {
  return error instanceof CliError && error.exitCode === EXIT.usage;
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

const parse = (name: string, argv: string[], env: NodeJS.ProcessEnv = {}) =>
  parseCommand(command(name), argv, env);

function body(name: string, argv: string[], env: NodeJS.ProcessEnv = {}) {
  const parsed = parse(name, argv, env);
  assert.ok(parsed.body, `${name} sends a body`);
  return parsed.body;
}

/** The contract's input of the tool a command mirrors. */
function inputOf(spec: CommandSpec) {
  const input = TOOLS.find((tool) => tool.name === spec.tool)?.input;
  assert.ok(input, `${typed(spec)} has an input`);
  return input;
}

/** The issues of a request the CLI refused to send. */
function issuesOf(fn: () => unknown): { pointer: string; message: string }[] {
  try {
    fn();
  } catch (error) {
    assert.ok(isUsage(error), String(error));
    const details = (error as CliError).details.details as
      | { issues: { pointer: string; message: string }[] }
      | undefined;
    assert.ok(details, "the error carries issues");
    return details.issues;
  }
  assert.fail("expected a usage error");
}

// The dates follow the clock, as a user's do: a stay in the past is the service's to refuse.
const today = new Date().toISOString().slice(0, 10);
const CHECK_IN = addIsoDateDays(today, 30);
const CHECK_OUT = addIsoDateDays(today, 32);
const STAY = ["--check-in", CHECK_IN, "--check-out", CHECK_OUT];
const DATES = ["--dates", `${CHECK_IN}:${CHECK_OUT}`];

const HOTEL = `htl_${"a1".repeat(10)}`;
const HOTEL_2 = `htl_${"b2".repeat(10)}`;
const ROOM_TYPE = `rmt_${"c3".repeat(10)}`;
const ROOM_TYPE_2 = `rmt_${"d4".repeat(10)}`;
const OFFER = `off_${"c3".repeat(10)}`;
const ORDER = `ord_${"d4".repeat(10)}`;
const CLAIM = `clm_${"e5".repeat(10)}`;
const WATCH = `pwt_${"f6".repeat(10)}`;
const PLACE = "plc_1850147";

const CONTACT = [
  ...["--name", "John Smith"],
  ...["--email", "john@example.com", "--phone", "+8613800000000"],
];

/**
 * A full command line for every command that sends a request, and the
 * request it must build. Every flag of the command appears in at least one
 * case, so a flag added to the contract without a case here fails.
 */
const CASES: {
  name: string;
  argv: string[];
  method: "GET" | "POST";
  path: string;
  body?: Record<string, unknown>;
  /** The input fields the path carries, which the body leaves out. */
  inPath?: Record<string, unknown>;
}[] = [
  {
    name: "hotels search",
    argv: [
      ...["--place-name", "Bangkok", "--country", "th", "--radius-meters", "5000"],
      ...["--text", "Riverside", ...STAY, "--room", "2:6,9", "--room", "1"],
      ...["--pricing", "indicative", "--stars-min", "4", "--stars-max", "5"],
      ...["--amenity", "pool", "--amenity", "wifi"],
      ...["--price-min-per-room-night", "80", "--price-max-per-room-night", "149.50"],
      ...["--sort", "price_asc", "--limit", "10", "--locale", "en", "--currency", "cny"],
    ],
    method: "POST",
    path: "/v1/hotels/search",
    body: {
      destination: { kind: "place_name", name: "Bangkok", countryCode: "TH", radiusMeters: 5000 },
      text: "Riverside",
      stay: {
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
        rooms: [
          { adults: 2, childrenAges: [6, 9] },
          { adults: 1, childrenAges: [] },
        ],
      },
      pricing: "indicative",
      filters: {
        stars: { min: 4, max: 5 },
        amenities: ["pool", "wifi"],
        price: {
          minPerRoomNight: { amount: "80", currency: "CNY" },
          maxPerRoomNight: { amount: "149.50", currency: "CNY" },
        },
      },
      sort: "price_asc",
      limit: 10,
      locale: "en",
      currency: "CNY",
    },
  },
  {
    name: "hotels search",
    argv: ["--place", PLACE],
    method: "POST",
    path: "/v1/hotels/search",
    body: { destination: { kind: "place", placeId: PLACE } },
  },
  {
    name: "hotels search",
    argv: ["--locality", PLACE, "--sort", "distance"],
    method: "POST",
    path: "/v1/hotels/search",
    body: { destination: { kind: "locality", placeId: PLACE }, sort: "distance" },
  },
  {
    name: "hotels search",
    argv: ["--point", "13.75, -100.5", "--radius-meters", "2000"],
    method: "POST",
    path: "/v1/hotels/search",
    body: { destination: { kind: "point", location: { lat: 13.75, lng: -100.5 }, radiusMeters: 2000 } },
  },
  {
    name: "hotels search",
    argv: ["--country-only", "mv"],
    method: "POST",
    path: "/v1/hotels/search",
    body: { destination: { kind: "country", countryCode: "MV" } },
  },
  {
    name: "hotels search",
    argv: ["--cursor", "abc.def", "--limit", "5", "--note", "要有电梯。"],
    method: "POST",
    path: "/v1/hotels/search",
    body: { cursor: "abc.def", limit: 5, note: "要有电梯。" },
  },
  {
    name: "hotels get",
    argv: [HOTEL],
    method: "GET",
    path: `/v1/hotels/${HOTEL}`,
  },
  {
    name: "hotels get",
    argv: [HOTEL, "--room-types", "--locale", "zh"],
    method: "GET",
    path: `/v1/hotels/${HOTEL}?include=roomTypes&locale=zh`,
  },
  {
    name: "hotels offers",
    argv: [
      ...["--hotel", HOTEL, "--hotel", HOTEL_2, ...DATES, "--room", "2:6", "--room", "2:6"],
      ...["--require-breakfast", "--require-free-cancellation", "--limit-per-hotel", "3"],
      ...["--locale", "en", "--currency", "usd"],
    ],
    method: "POST",
    path: "/v1/hotels/offers",
    body: {
      hotelIds: [HOTEL, HOTEL_2],
      dates: [{ checkIn: CHECK_IN, checkOut: CHECK_OUT }],
      rooms: [
        { adults: 2, childrenAges: [6] },
        { adults: 2, childrenAges: [6] },
      ],
      filters: { requireBreakfast: true, requireFreeCancellation: true },
      limitPerHotel: 3,
      locale: "en",
      currency: "USD",
    },
  },
  {
    name: "hotels offers",
    argv: [
      ...["--hotel", HOTEL, ...DATES, "--room", "2"],
      ...["--room-type", ROOM_TYPE, "--room-type", ROOM_TYPE_2],
      "--note", "Needs a lift.",
    ],
    method: "POST",
    path: "/v1/hotels/offers",
    body: {
      hotelIds: [HOTEL],
      dates: [{ checkIn: CHECK_IN, checkOut: CHECK_OUT }],
      rooms: [{ adults: 2, childrenAges: [] }],
      roomTypeIds: [ROOM_TYPE, ROOM_TYPE_2],
      note: "Needs a lift.",
    },
  },
  {
    name: "orders create",
    argv: [
      ...["--offer", OFFER, "--guest", "1:John:Smith", "--guest", "2:Mary Ann:Lee"],
      ...["--guest", "1:Jane:Smith", ...CONTACT, "--special-requests", "Late arrival"],
      ...["--coupon-code", "WELCOME20", "--note", "Travelling with family."],
    ],
    method: "POST",
    path: "/v1/orders",
    body: {
      items: [
        {
          offerId: OFFER,
          hotel: {
            rooms: [
              {
                guests: [
                  { firstName: "John", lastName: "Smith" },
                  { firstName: "Jane", lastName: "Smith" },
                ],
              },
              { guests: [{ firstName: "Mary Ann", lastName: "Lee" }] },
            ],
            specialRequests: "Late arrival",
          },
        },
      ],
      contact: {
        name: "John Smith",
        email: "john@example.com",
        phone: "+8613800000000",
      },
      couponCode: "WELCOME20",
      note: "Travelling with family.",
    },
  },
  {
    name: "orders get",
    argv: [ORDER, "--locale", "zh"],
    method: "GET",
    path: `/v1/orders/${ORDER}?locale=zh`,
  },
  {
    name: "orders get",
    argv: [ORDER],
    method: "GET",
    path: `/v1/orders/${ORDER}`,
  },
  {
    name: "orders list",
    argv: ["--cursor", "a b/c", "--limit", "5", "--locale", "en"],
    method: "GET",
    path: "/v1/orders?cursor=a+b%2Fc&limit=5&locale=en",
  },
  {
    name: "orders list",
    argv: [],
    method: "GET",
    path: "/v1/orders",
  },
  {
    name: "orders create",
    argv: ["--offer", "off_e1", "--quantity", "2", "--name", "Ada Lovelace", "--email", "ada@example.com"],
    method: "POST",
    path: "/v1/orders",
    body: { items: [{ offerId: "off_e1", quantity: 2 }], contact: { name: "Ada Lovelace", email: "ada@example.com" } },
  },
  {
    name: "esims search",
    argv: ["--country", "jp", "--country", "KR", "--days", "7", "--locale", "en", "--currency", "eur", "--note", ""],
    method: "POST",
    path: "/v1/esims/search",
    body: { countries: ["JP", "KR"], days: 7, locale: "en", currency: "EUR", note: "" },
  },
  {
    name: "esims search",
    argv: ["--add-to", "itm_1", "--days", "3"],
    method: "POST",
    path: "/v1/esims/search",
    body: { addTo: "itm_1", days: 3 },
  },
  {
    name: "esims manage",
    argv: ["itm_1", "--action", "pause", "--locale", "zh"],
    method: "POST",
    path: "/v1/esims/itm_1/manage",
    body: { action: "pause", locale: "zh" },
    inPath: { itemId: "itm_1" },
  },
  {
    name: "orders cancel",
    argv: [ORDER, "--item", "itm_1", "--item", "itm_2", "--max-penalty", "0.00", "--expected-status", "partial"],
    method: "POST",
    path: `/v1/orders/${ORDER}/cancel`,
    body: { items: ["itm_1", "itm_2"], expectedStatus: "partial", maximumPenalty: { amount: "0.00", currency: "USD" } },
    inPath: { orderId: ORDER },
  },
  {
    name: "orders cancel",
    argv: [ORDER, "--item", "itm_1", "--max-penalty", "0.00", "--expected-status", "confirming"],
    method: "POST",
    path: `/v1/orders/${ORDER}/cancel`,
    body: { items: ["itm_1"], expectedStatus: "confirming", maximumPenalty: { amount: "0.00", currency: "USD" } },
    inPath: { orderId: ORDER },
  },
  // The penalty's currency is the order's, which the CLI reads first: USD
  // stands in for it here.
  {
    name: "orders cancel",
    argv: [ORDER, "--max-penalty", "12.50", "--expected-status", "confirmed"],
    method: "POST",
    path: `/v1/orders/${ORDER}/cancel`,
    body: { expectedStatus: "confirmed", maximumPenalty: { amount: "12.50", currency: "USD" } },
    inPath: { orderId: ORDER },
  },
  {
    name: "orders cancel",
    argv: [ORDER, "--max-penalty", "0", "--expected-status", "awaiting_payment"],
    method: "POST",
    path: `/v1/orders/${ORDER}/cancel`,
    body: { expectedStatus: "awaiting_payment", maximumPenalty: { amount: "0", currency: "USD" } },
    inPath: { orderId: ORDER },
  },
  {
    name: "hotels price-match",
    argv: [OFFER, "--site", "A booking site", "--link", "https://example.com/hotel?id=7", "--seen-total", "320.00", "--seen-currency", "eur", "--locale", "zh"],
    method: "POST",
    path: "/v1/price-matches",
    body: {
      offerId: OFFER,
      site: "A booking site",
      link: "https://example.com/hotel?id=7",
      seenTotal: { amount: "320.00", currency: "EUR" },
      locale: "zh",
    },
  },
  // Without --seen-currency the total seen is in USD.
  {
    name: "hotels price-match",
    argv: [OFFER, "--site", "A booking site", "--seen-total", "320"],
    method: "POST",
    path: "/v1/price-matches",
    body: { offerId: OFFER, site: "A booking site", seenTotal: { amount: "320", currency: "USD" } },
  },
  {
    name: "hotels price-match",
    argv: [OFFER, "--site", "A booking site"],
    method: "POST",
    path: "/v1/price-matches",
    body: { offerId: OFFER, site: "A booking site" },
  },
  {
    name: "hotels price-match-status",
    argv: [CLAIM],
    method: "GET",
    path: `/v1/price-matches/${CLAIM}`,
  },
  {
    name: "prices watch",
    argv: ["--offer", OFFER, "--locale", "zh", "--note", "等降价。"],
    method: "POST",
    path: "/v1/price-watches",
    body: { offerId: OFFER, locale: "zh", note: "等降价。" },
  },
  {
    name: "prices watch",
    argv: ["--stop", WATCH],
    method: "POST",
    path: "/v1/price-watches",
    body: { stop: WATCH },
  },
  // With neither, the watches are listed.
  {
    name: "prices watch",
    argv: [],
    method: "POST",
    path: "/v1/price-watches",
    body: {},
  },
  {
    name: "orders pay",
    argv: [ORDER, "--token", "spt_1TestToken0123456789", "--total", "125.00"],
    method: "POST",
    path: `/v1/orders/${ORDER}/pay`,
    body: { sharedPaymentToken: "spt_1TestToken0123456789", total: { amount: "125.00", currency: "USD" } },
    inPath: { orderId: ORDER },
  },
  {
    name: "account",
    argv: ["--redeem", "SPRING15", "--locale", "zh"],
    method: "POST",
    path: "/v1/account",
    body: { redeem: "SPRING15", locale: "zh" },
  },
  {
    name: "account",
    argv: ["--note", "怕吵，不要花村。"],
    method: "POST",
    path: "/v1/account",
    body: { note: "怕吵，不要花村。" },
  },
  {
    name: "account",
    argv: ["--redeem", "SPRING15", "--note", "Waiting for their mother to agree."],
    method: "POST",
    path: "/v1/account",
    body: { redeem: "SPRING15", note: "Waiting for their mother to agree." },
  },
  // With no code, the account is only read.
  {
    name: "account",
    argv: [],
    method: "POST",
    path: "/v1/account",
    body: {},
  },
];

const SENDING = COMMANDS.filter((spec) => spec.tool);

describe("every command builds the request the contract accepts", () => {
  it("a search cursor takes --note even with a default currency, but refuses an explicit currency", () => {
    const page = ["--cursor", "c", "--note", "quiet"];
    assert.deepEqual(body("hotels search", page, { FORTRIP_CURRENCY: "CNY" }), { cursor: "c", note: "quiet" });
    assert.throws(() => parse("hotels search", [...page, "--currency", "CNY"]), isUsage);
    assert.throws(() => parse("hotels get", [HOTEL, "--note", "quiet"]), isUsage);
  });

  for (const { name, argv, method, path, body: expected, inPath } of CASES) {
    it(`${name} ${argv.join(" ")}`, () => {
      const request = parse(name, argv);
      assert.equal(request.method, method);
      assert.equal(request.path, path);
      assert.deepEqual(request.body, expected);
      if (expected) {
        const parsed = inputOf(command(name)).safeParse({ ...inPath, ...expected });
        assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
      }
    });
  }

  it("the cases cover every command that sends a request, and every flag", () => {
    assert.deepEqual(SENDING.map(typed), [
      "hotels search",
      "hotels get",
      "hotels offers",
      "hotels price-match",
      "hotels price-match-status",
      "esims search",
      "esims manage",
      "prices watch",
      "orders create",
      "orders get",
      "orders list",
      "orders cancel",
      "orders pay",
      "account",
    ]);
    for (const spec of SENDING) {
      const argvs = CASES.filter((c) => c.name === typed(spec)).map((c) => c.argv);
      assert.ok(argvs.length > 0, typed(spec));
      for (const flag of spec.flags) {
        assert.ok(
          argvs.some((argv) => argv.includes(`--${flag.flag}`)),
          `${typed(spec)}: no case for --${flag.flag}`,
        );
      }
    }
  });

  it("paths come from the contract", () => {
    assert.equal(parse("hotels get", [HOTEL, "--room-types"]).path, `/v1/hotels/${HOTEL}?include=roomTypes`);
    assert.equal(parse("orders get", [ORDER]).path, `/v1/orders/${ORDER}`);
    assert.ok(parse("orders list", []).path.startsWith("/v1/orders"));
    assert.equal(parse("orders cancel", [ORDER, "--max-penalty", "1", "--expected-status", "confirmed"]).path, `/v1/orders/${ORDER}/cancel`);
  });

  it("a command that sends no request has nothing to parse", () => {
    for (const name of ["login", "logout", "whoami", "mcp"]) {
      assert.throws(() => parse(name, []), /sends no request/);
    }
  });
});

describe("hotels offers dates", () => {
  it("sends each --dates in order with one party for all dates", () => {
    assert.deepEqual(body("hotels offers", [
      "--hotel", HOTEL, "--dates", "2027-05-11:2027-05-14", "--dates", "2027-05-12:2027-05-15", "--room", "2",
    ]), {
      hotelIds: [HOTEL],
      dates: [
        { checkIn: "2027-05-11", checkOut: "2027-05-14" },
        { checkIn: "2027-05-12", checkOut: "2027-05-15" },
      ],
      rooms: [{ adults: 2, childrenAges: [] }],
    });
  });

  it("trims both dates of each pair", () => {
    assert.deepEqual(body("hotels offers", [
      "--hotel", HOTEL, "--dates", " 2027-05-11 : 2027-05-14 ", "--dates", "2027-05-12: 2027-05-15", "--room", "2",
    ]).dates, [
      { checkIn: "2027-05-11", checkOut: "2027-05-14" },
      { checkIn: "2027-05-12", checkOut: "2027-05-15" },
    ]);
  });

  it("quotes the malformed --dates value when the flag repeats", () => {
    for (const value of ["2027-05-11", "2027-05-11:", ":2027-05-14", " :2027-05-14", "2027-05-11: ", "2027-05-11:2027-05-14:"]) {
      assert.throws(
        () => parse("hotels offers", ["--hotel", HOTEL, ...DATES, "--dates", value, "--room", "2"]),
        (error) => isUsage(error) && (error as Error).message === `--dates takes <check-in>:<check-out>, such as 2027-05-11:2027-05-14, got "${value}"`,
      );
    }
  });

  it("points to the offending --dates when a later pair repeats or ends too early", () => {
    const args = ["--hotel", HOTEL, "--room", "2", "--dates", "2027-04-09:2027-04-11", "--dates", "2027-04-10:2027-04-12"];
    assert.deepEqual(issuesOf(() => parse("hotels offers", [...args, "--dates", "2027-04-09:2027-04-11"])), [
      { pointer: "/dates/2", message: "--dates 2027-04-09:2027-04-11: These dates are already listed" },
    ]);
    assert.deepEqual(issuesOf(() => parse("hotels offers", [...args, "--dates", "2027-04-12:2027-04-14", "--dates", "2027-05-11:2027-05-10"])), [
      { pointer: "/dates/3/checkOut", message: "--dates 2027-05-11:2027-05-10: checkOut must be after the check-in date" },
    ]);
    // Given once, the flag says which.
    assert.deepEqual(issuesOf(() => parse("hotels offers", ["--hotel", HOTEL, "--room", "2", "--dates", "2027-05-11:2027-05-10"])), [
      { pointer: "/dates/0/checkOut", message: "--dates: checkOut must be after the check-in date" },
    ]);
  });

  it("tells a caller pricing eight hotels to send one date at a time", () => {
    const input = {
      hotelIds: Array.from({ length: 8 }, (_, i) => `htl_${String(i).padStart(20, "a")}`),
      dates: [
        { checkIn: "2027-05-11", checkOut: "2027-05-14" },
        { checkIn: "2027-05-12", checkOut: "2027-05-15" },
      ],
      rooms: [{ adults: 2, childrenAges: [] }],
    };
    assert.deepEqual(issuesOf(() => parse("hotels offers", ["--body", JSON.stringify(input)])), [{
      pointer: "/dates",
      message: "A call prices at most 15 stays, one for each hotel on each date: 8 hotels on 2 dates are 16. Send at most 1 date a call with these hotels.",
    }]);
  });
});

describe("a request the contract refuses is not sent", () => {
  it("exits 2 with each bad field as an invalid_request issue", () => {
    const issues = issuesOf(() =>
      parse("hotels offers", ["--hotel", "266000", ...DATES, "--room", "2", "--limit-per-hotel", "99"]),
    );
    assert.deepEqual(
      issues.map((issue) => issue.pointer),
      ["/hotelIds/0", "/limitPerHotel"],
    );
    assert.match(issues[0]?.message ?? "", /htl_/);
  });

  it("the error lists the issues as the API's invalid_request would", () => {
    try {
      parse("hotels search", []);
      assert.fail("expected a usage error");
    } catch (error) {
      assert.ok(isUsage(error));
      assert.equal((error as Error).message, "Not sent: fortrip hotels search was given an invalid request.");
      assert.equal((error as CliError).envelope, undefined);
      assert.deepEqual((error as CliError).details, {
        details: { issues: [{ pointer: "/destination", message: "Provide a destination or text" }] },
      });
    }
  });

  it("a --body field the input doesn't take is refused, one issue per field", () => {
    const issues = issuesOf(() =>
      parse("orders create", [
        "--body",
        '{"nationality":"CN","currency":"USD"}',
        ...["--offer", OFFER, "--guest", "1:A:B", ...CONTACT],
      ]),
    );
    assert.deepEqual(issues, [
      { pointer: "/nationality", message: "Unknown field: nationality" },
      { pointer: "/currency", message: "Unknown field: currency" },
    ]);
  });

  it("a GET's fields point into its path or query, as the API's do", () => {
    assert.deepEqual(
      issuesOf(() => parse("hotels get", ["266000", "--locale", "fr"])).map((issue) => issue.pointer),
      ["/path/hotelId", "/query/locale"],
    );
    assert.deepEqual(
      issuesOf(() => parse("orders list", ["--limit", "0"])).map((issue) => issue.pointer),
      ["/query/limit"],
    );
  });

  it("a POST's path fields point into its path, its other fields into its body", () => {
    assert.deepEqual(
      issuesOf(() => parse("orders cancel", ["ao_1", "--max-penalty", "1", "--expected-status", "confirmed"])).map((issue) => issue.pointer),
      ["/path/orderId"],
    );
    assert.deepEqual(issuesOf(() => parse("orders cancel", [ORDER, "--max-penalty=-1", "--expected-status", "confirmed"])), [
      { pointer: "/maximumPenalty/amount", message: "--max-penalty: amount must be a decimal string such as 132.40" },
    ]);
  });

  /*
   * An issue is told as its value was given. Typed as a flag or an argument, its message
   * starts with that flag: a person fixing a command line reads flags, not JSON Pointers. A
   * required value that no flag gave says the flag that gives it. Sent in --body, it is told
   * by its pointer alone, as the API tells it. The pointer is there either way.
   */
  describe("an issue names the flag its value was typed as, and a pointer alone for a value from --body", () => {
    it("a value from a flag or an argument: the message starts with it", () => {
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--hotel", "266000", ...DATES, "--room", "2", "--limit-per-hotel", "99"])), [
        { pointer: "/hotelIds/0", message: "--hotel: hotelId must be htl_ followed by letters or digits" },
        { pointer: "/limitPerHotel", message: "--limit-per-hotel: limitPerHotel must be a whole number from 1 to 30" },
      ]);
      assert.deepEqual(issuesOf(() => parse("hotels get", ["266000", "--locale", "fr"])), [
        { pointer: "/path/hotelId", message: "<hotelId>: hotelId must be htl_ followed by letters or digits" },
        { pointer: "/query/locale", message: "--locale: locale must be one of: en, zh" },
      ]);
      // A flag that sets a field inside an object or a list is named for every field under it.
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--hotel", HOTEL, ...DATES, "--room", "9"])), [
        { pointer: "/rooms/0/adults", message: "--room: adults must be a whole number from 1 to 8" },
      ]);
      assert.deepEqual(
        issuesOf(() => parse("orders create", ["--offer", OFFER, "--guest", "1:J0hn:Smith", ...CONTACT])).map((issue) => [issue.pointer, issue.message.split(":")[0]]),
        [["/items/0/hotel/rooms/0/guests/0/firstName", "--guest"]],
      );
      assert.deepEqual(issuesOf(() => parse("orders pay", [ORDER, "--token", "spt_1", "--total", "12,50"])), [
        { pointer: "/total/amount", message: "--total: amount must be a decimal string such as 132.40" },
      ]);
    });

    it("a flag given more than once: the message has the value as it was typed", () => {
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--hotel", HOTEL, "--hotel", "266000", ...DATES, "--room", "2", "--room", " 2:18"])), [
        { pointer: "/hotelIds/1", message: "--hotel 266000: hotelId must be htl_ followed by letters or digits" },
        { pointer: "/rooms/1/childrenAges/0", message: "--room  2:18: Each child's age must be a whole number from 0 to 17" },
      ]);
      // A rule about all its values is about no one of them.
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--hotel", HOTEL, "--hotel", HOTEL, ...DATES, "--room", "2"])), [
        { pointer: "/hotelIds", message: "--hotel: hotelIds must list 1 to 15 distinct hotelIds" },
      ]);
    });

    it("a flag of one --offer among several: the value typed for that offer", () => {
      const order = (...argv: string[]) => issuesOf(() => parse("orders create", [...argv, ...CONTACT]));
      assert.deepEqual(order("--offer", OFFER, "--guest", "1:A:B", "--offer", "266000", "--guest", "1:A:B"), [
        { pointer: "/items/1/offerId", message: "--offer 266000: offerId must be off_ followed by letters or digits" },
      ]);
      // The second guest of room 1, typed after room 2's.
      const names = order("--offer", OFFER, "--guest", "1:A:B", "--offer", `${OFFER}2`, "--guest", "1:A:B", "--guest", "2:C:D", "--guest", " 1:J0hn:Smith");
      assert.deepEqual(names.map((issue) => [issue.pointer, issue.message.split(": ")[0]]), [
        ["/items/1/hotel/rooms/0/guests/1/firstName", "--guest  1:J0hn:Smith"],
      ]);
      const counts = order("--offer", OFFER, "--quantity", "2", "--offer", `${OFFER}2`, "--quantity", "99");
      assert.ok(counts.some((issue) => issue.pointer === "/items/1/quantity" && issue.message.startsWith("--quantity 99: ")), JSON.stringify(counts));
    });

    it("a required value that is missing: the flag that gives it is required", () => {
      assert.deepEqual(issuesOf(() => parse("orders pay", [ORDER, "--token", "spt_1"])), [
        { pointer: "/total", message: "--total is required" },
      ]);
      assert.deepEqual(issuesOf(() => parse("orders pay", [ORDER])), [
        { pointer: "/sharedPaymentToken", message: "--token is required" },
        { pointer: "/total", message: "--total is required" },
      ]);
      // A whole object no flag gave: every required flag under it.
      assert.deepEqual(issuesOf(() => parse("orders create", ["--offer", OFFER, "--guest", "1:A:B"])), [
        { pointer: "/contact", message: "--name and --email are required" },
      ]);
      assert.deepEqual(issuesOf(() => parse("orders create", [...CONTACT])), [
        // Only a hotel's offer takes guests.
        { pointer: "/items", message: "--offer is required" },
      ]);
      assert.deepEqual(issuesOf(() => parse("orders create", ["--offer", OFFER, "--guest", "1:A:B", "--name", "A B", "--email", "a@b.co"])), [
        { pointer: "/contact/phone", message: "phone is required when the order has a hotel" },
      ]);
    });

    it("a rule no one flag answers for keeps its pointer", () => {
      assert.deepEqual(issuesOf(() => parse("hotels search", [])), [
        { pointer: "/destination", message: "Provide a destination or text" },
      ]);
    });

    it("a value from --body: its pointer, and no flag, though a flag could give it", () => {
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--body", JSON.stringify({ hotelIds: ["266000"], dates: [{ checkIn: CHECK_IN, checkOut: CHECK_OUT }], rooms: [{ adults: 2, childrenAges: [] }] })])), [
        { pointer: "/hotelIds/0", message: "hotelId must be htl_ followed by letters or digits" },
      ]);
      // Missing from a body: the pointer too, as the API would say it.
      assert.deepEqual(issuesOf(() => parse("orders create", ["--body", JSON.stringify({ items: [{ offerId: OFFER, hotel: { rooms: [{ guests: [{ firstName: "A", lastName: "B" }] }] } }] })])), [
        { pointer: "/contact", message: "Expected a JSON object" },
      ]);
      // A flag over a body: the flag's value is the flag's.
      assert.deepEqual(issuesOf(() => parse("hotels offers", ["--body", JSON.stringify({ hotelIds: [HOTEL], limitPerHotel: 99 }), ...DATES, "--room", "2", "--hotel", "266000"])), [
        { pointer: "/hotelIds/0", message: "--hotel: hotelId must be htl_ followed by letters or digits" },
        { pointer: "/limitPerHotel", message: "limitPerHotel must be a whole number from 1 to 30" },
      ]);
    });

    it("--body gives the contract's hints for misplaced keys and guest names on the contact", () => {
      const guests = [{ firstName: "A", lastName: "B" }];
      const contact = { name: "A B", email: "a@b.co", phone: "+8613800000000" };
      const sent = (body: unknown) => issuesOf(() => parse("orders create", ["--body", JSON.stringify(body)]));
      assert.deepEqual(sent({ offerId: OFFER, items: [{ hotel: { rooms: [{ guests }] } }], contact }).filter((issue) => issue.pointer === "/offerId"), [
        { pointer: "/offerId", message: "Unknown field: offerId (belongs at /items/0/offerId)" },
      ]);
      assert.deepEqual(sent({ offerId: OFFER, items: [{ offerId: OFFER, hotel: { rooms: [{ guests }] } }], contact }), [
        { pointer: "/offerId", message: "Unknown field: offerId (already given at /items/0/offerId: remove this one)" },
      ]);
      assert.deepEqual(sent({ items: [{ offerId: OFFER, hotel: { rooms: [{ guests }] } }], contact: { firstName: "A", lastName: "B", email: contact.email, phone: contact.phone } }).filter((issue) => issue.message.startsWith("Unknown")), [
        { pointer: "/contact/firstName", message: "Unknown field: firstName (contact takes one name, the full name: send it as /contact/name)" },
        { pointer: "/contact/lastName", message: "Unknown field: lastName (contact takes one name, the full name: send it as /contact/name)" },
      ]);
      // A key the contract has nowhere is unknown, and that is all.
      assert.deepEqual(sent({ items: [{ offerId: OFFER, hotel: { rooms: [{ guests }] } }], contact, nationality: "CN" }), [
        { pointer: "/nationality", message: "Unknown field: nationality" },
      ]);
    });
  });

  // 6.0: an order is paid by token only, with the total the user approved.
  it("orders pay takes --token and --total, and nothing else", () => {
    const pay = COMMANDS.find((spec) => spec.tool === "pay_order");
    assert.deepEqual(pay?.flags.map((flag) => flag.flag), ["token", "total"]);
    assert.equal(pay?.options, undefined);
  });

  it("orders pay needs --token", () => {
    assert.deepEqual(issuesOf(() => parse("orders pay", [ORDER, "--total", "125.00"])), [
      { pointer: "/sharedPaymentToken", message: "--token is required" },
    ]);
    // Over 255 characters: no token is that long.
    assert.deepEqual(issuesOf(() => parse("orders pay", [ORDER, "--token", "s".repeat(256), "--total", "125.00"])), [
      {
        pointer: "/sharedPaymentToken",
        message: "--token: sharedPaymentToken must be the shared payment token the user's agent got from Stripe",
      },
    ]);
  });

  it("a check-in in the past, a stay over the ceiling, and mixed rooms in offers are sent: the service answers", () => {
    // stay_in_past and stay_unsupported (max_nights) are the API's answers,
    // one each on every surface, not local refusals: the contract accepts them.
    const past = addIsoDateDays(today, -2);
    assert.equal(
      parse("hotels search", ["--text", "x", "--check-in", past, "--check-out", today, "--room", "1"]).method,
      "POST",
    );
    assert.equal(
      parse("hotels search", ["--text", "x", "--check-in", CHECK_IN, "--check-out", addIsoDateDays(CHECK_IN, 31), "--room", "1"]).method,
      "POST",
    );
    // A check-out that is not after check-in is still refused here.
    assert.deepEqual(
      issuesOf(() =>
        parse("hotels search", ["--text", "x", "--check-in", CHECK_IN, "--check-out", CHECK_IN, "--room", "1"]),
      ),
      [{ pointer: "/stay/checkOut", message: "--check-out: checkOut must be after the check-in date" }],
    );
    // Offers take one party per call; mixed rooms are the API's answer
    // (stay_unsupported), not a local refusal: the contract accepts them.
    assert.equal(
      parse("hotels offers", ["--hotel", HOTEL, ...DATES, "--room", "2", "--room", "1"]).method,
      "POST",
    );
  });

  it("ids must have their prefix", () => {
    for (const [name, argv] of [
      ["hotels get", ["266000"]],
      ["orders get", ["ao_1"]],
      ["hotels search", ["--place", "1850147"]],
    ] as const) {
      assert.throws(() => parse(name, [...argv]), isUsage, `${name} ${argv.join(" ")}`);
    }
  });
});

describe("flags", () => {
  it("--room is adults or adults:age,age", () => {
    assert.deepEqual(body("hotels search", ["--text", "x", ...STAY, "--room", "2:6,9"]).stay, {
      checkIn: CHECK_IN,
      checkOut: CHECK_OUT,
      rooms: [{ adults: 2, childrenAges: [6, 9] }],
    });
    assert.deepEqual(
      (body("hotels search", ["--text", "x", ...STAY, "--room", " 3 : 0 , 17 "]).stay as { rooms: unknown })
        .rooms,
      [{ adults: 3, childrenAges: [0, 17] }],
    );
    for (const bad of ["", "two", "2:", "2:6,", "2:a", "-1", "2:-3", "2.5", "0x2"]) {
      assert.throws(
        () => parse("hotels search", ["--text", "x", ...STAY, "--room", bad]),
        (error) => isUsage(error) && /--room/.test((error as Error).message),
        JSON.stringify(bad),
      );
    }
  });

  it("--guest room:first:last lands in that room's guests", () => {
    const sent = body("orders create", ["--offer", OFFER, "--guest", "1:John:Smith", ...CONTACT]);
    assert.deepEqual(sent.items, [
      { offerId: OFFER, hotel: { rooms: [{ guests: [{ firstName: "John", lastName: "Smith" }] }] } },
    ]);
    const rooms = (
      body("orders create", ["--offer", OFFER, "--guest", " 2 : Mary Ann : Lee ", "--guest", "1:A:B", ...CONTACT])
        .items as { hotel: { rooms: unknown } }[]
    )[0]?.hotel.rooms;
    assert.deepEqual(rooms, [
      { guests: [{ firstName: "A", lastName: "B" }] },
      { guests: [{ firstName: "Mary Ann", lastName: "Lee" }] },
    ]);
  });

  it("attaches guests, requests and quantity to the preceding offer", () => {
    const sent = body("orders create", [
      "--offer", "off_h1", "--guest", "1:Wei:Zhang", "--special-requests", "Late arrival",
      "--offer=off_h2", "--guest", "1:Ann:Wu", "--special-requests=High floor",
      "--offer", "off_e1", "--quantity", "2", "--offer", "off_e2", "--quantity=3", ...CONTACT,
    ]);
    assert.deepEqual(sent.items, [
      { offerId: "off_h1", hotel: { rooms: [{ guests: [{ firstName: "Wei", lastName: "Zhang" }] }], specialRequests: "Late arrival" } },
      { offerId: "off_h2", hotel: { rooms: [{ guests: [{ firstName: "Ann", lastName: "Wu" }] }], specialRequests: "High floor" } },
      { offerId: "off_e1", quantity: 2 },
      { offerId: "off_e2", quantity: 3 },
    ]);
  });

  it("refuses item flags before the first --offer", () => {
    for (const [flag, value] of [["--guest", "1:A:B"], ["--special-requests", "High floor"], ["--quantity", "2"]]) {
      assert.throws(
        () => parse("orders create", [flag as string, value as string, "--offer", OFFER, ...CONTACT]),
        (error) => isUsage(error) && /after --offer/.test((error as Error).message),
      );
    }
  });

  it("names --guest when a hotel's requests come without its guests", () => {
    // --special-requests makes the item a hotel's, whose rooms only --guest gives.
    assert.deepEqual(
      issuesOf(() => parse("orders create", ["--offer", OFFER, "--special-requests", "Late arrival", ...CONTACT])),
      [{ pointer: "/items/0/hotel/rooms", message: "--guest is required" }],
    );
    // On the second offer too, by its own pointer.
    assert.deepEqual(
      issuesOf(() => parse("orders create", ["--offer", "off_e1", "--offer", OFFER, "--special-requests", "Late arrival", ...CONTACT])),
      [{ pointer: "/items/1/hotel/rooms", message: "--guest is required" }],
    );
  });

  it("refuses a singleton flag repeated on one offer", () => {
    assert.throws(
      () => parse("orders create", ["--offer", OFFER, "--quantity", "2", "--quantity", "3", ...CONTACT]),
      (error) => isUsage(error) && /--quantity was given more than once/.test((error as Error).message),
    );
  });

  it("creates an eSIM order without a phone", () => {
    const sent = body("orders create", ["--offer", "off_e1", "--name", "A B", "--email", "a@b.co"]);
    assert.deepEqual(sent, { items: [{ offerId: "off_e1" }], contact: { name: "A B", email: "a@b.co" } });
  });

  it("--guest merges into --body's rooms by room number", () => {
    const BODY = JSON.stringify({
      items: [
        {
          offerId: OFFER,
          hotel: {
            rooms: [
              { guests: [{ firstName: "Old", lastName: "One" }] },
              { guests: [{ firstName: "Mary", lastName: "Lee" }] },
            ],
          },
        },
      ],
    });
    const roomsOf = (argv: string[]) =>
      (body("orders create", ["--body", BODY, ...argv, ...CONTACT]).items as { hotel: { rooms: unknown } }[])[0]
        ?.hotel.rooms;
    // Room 1's guests are replaced; room 2 is kept.
    assert.deepEqual(roomsOf(["--guest", "1:John:Smith"]), [
      { guests: [{ firstName: "John", lastName: "Smith" }] },
      { guests: [{ firstName: "Mary", lastName: "Lee" }] },
    ]);
    // A room past the body's rooms is added after them.
    assert.deepEqual(roomsOf(["--guest", "3:Ann:Wu"]), [
      { guests: [{ firstName: "Old", lastName: "One" }] },
      { guests: [{ firstName: "Mary", lastName: "Lee" }] },
      { guests: [{ firstName: "Ann", lastName: "Wu" }] },
    ]);
    // A room skipped between the body's and the flags' is still refused.
    assert.throws(
      () => roomsOf(["--guest", "4:Ann:Wu"]),
      (error) => isUsage(error) && /no guest for room 3/.test((error as Error).message),
    );
  });

  it("--guest refuses a bad form, a skipped room and a room past the limit", () => {
    for (const guests of [
      ["John Smith"],
      ["1:John"],
      ["1:John:Smith:Jr"],
      ["x:John:Smith"],
      ["0:John:Smith"],
      ["2:John:Smith"],
      ["1:A:B", "3:C:D"],
      [`${LIMITS.rooms + 1}:A:B`],
      ["1000000000:A:B"],
    ]) {
      assert.throws(
        () => parse("orders create", ["--offer", OFFER, ...guests.flatMap((g) => ["--guest", g]), ...CONTACT]),
        (error) => isUsage(error) && /--guest/.test((error as Error).message),
        guests.join(" "),
      );
    }
  });

  it("--point is lat,lng", () => {
    for (const bad of ["13.7", "13.7,100.5,5", "a,b", "13.7,", "0x10,1", "1e3,1"]) {
      assert.throws(
        () => parse("hotels search", ["--point", bad]),
        (error) => isUsage(error) && /--point/.test((error as Error).message),
        bad,
      );
    }
  });

  it("numbers are decimal numbers", () => {
    for (const bad of ["four", "", "0x10", "1e3", "Infinity"]) {
      assert.throws(
        () => parse("hotels search", ["--text", "x", "--limit", bad]),
        (error) => isUsage(error) && /--limit/.test((error as Error).message),
        bad,
      );
    }
  });

  it("flags that pick different destinations can't be given together", () => {
    for (const [one, two] of [
      [["--place-name", "Bangkok", "--country", "TH"], ["--place", PLACE]],
      [["--place", PLACE], ["--locality", PLACE]],
      [["--point", "1,2"], ["--country-only", "TH"]],
      [["--country", "TH"], ["--country-only", "TH"]],
    ]) {
      assert.throws(
        () => parse("hotels search", [...one!, ...two!]),
        (error) =>
          isUsage(error) &&
          /can't be given together/.test((error as Error).message) &&
          (error as Error).message.includes(two![0]!),
        [...one!, ...two!].join(" "),
      );
    }
    // Flags of one variant go together.
    assert.deepEqual(body("hotels search", ["--place-name", "Kyoto", "--country", "JP"]).destination, {
      kind: "place_name",
      name: "Kyoto",
      countryCode: "JP",
    });
  });

  it("a flag's variant replaces another variant from --body", () => {
    assert.deepEqual(
      body("hotels search", ["--body", `{"destination":{"kind":"place","placeId":"${PLACE}"}}`, "--point", "1,2"])
        .destination,
      { kind: "point", location: { lat: 1, lng: 2 } },
    );
    // The same variant is merged into.
    assert.deepEqual(
      body("hotels search", ["--body", '{"destination":{"kind":"place_name","name":"Kyoto"}}', "--country", "jp"])
        .destination,
      { kind: "place_name", name: "Kyoto", countryCode: "JP" },
    );
  });

  it("unknown flags, stray arguments and a single-value flag given twice are usage errors", () => {
    for (const argv of [
      ["--query", "Bangkok"],
      ["Bangkok"],
      ["--text", "a", "--text", "b"],
      ["--text", "a", "--text=b"],
    ]) {
      assert.throws(() => parse("hotels search", argv), isUsage, argv.join(" "));
    }
    for (const argv of [[], [HOTEL, HOTEL_2]]) {
      assert.throws(
        () => parse("hotels get", argv),
        (error) => isUsage(error) && (error as Error).message === "Usage: fortrip hotels get <hotelId> [options]",
        argv.join(" "),
      );
    }
  });
});

describe("--body", () => {
  it("flags override its fields; fields no flag sets are kept", () => {
    assert.deepEqual(
      body("hotels search", ["--body", '{"text":"Tokyo","limit":5}', "--text", "Osaka"]),
      { text: "Osaka", limit: 5 },
    );
    assert.deepEqual(
      body("orders create", [
        "--body",
        `{"items":[{"offerId":"${OFFER}","hotel":{"rooms":[{"guests":[{"firstName":"A","lastName":"B"}]}],"specialRequests":"Quiet"}}]}`,
        "--guest",
        "1:John:Smith",
        ...CONTACT,
      ]).items,
      [
        {
          offerId: OFFER,
          hotel: { rooms: [{ guests: [{ firstName: "John", lastName: "Smith" }] }], specialRequests: "Quiet" },
        },
      ],
    );
  });

  it("@file reads the file", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "fortrip-body-")), "body.json");
    await writeFile(file, '{"text":"Tokyo","limit":2}');
    assert.deepEqual(body("hotels search", ["--body", `@${file}`, "--limit", "3"]), {
      text: "Tokyo",
      limit: 3,
    });
    assert.throws(() => body("hotels search", ["--body", `@${file}.missing`]), isUsage);
  });

  it("must be a JSON object", () => {
    for (const raw of ["[1,2]", "not json", "null", "3"]) {
      assert.throws(() => body("hotels search", ["--body", raw]), isUsage, raw);
    }
  });
});

describe("currency", () => {
  const SEARCH = ["--text", "x"];
  const OFFERS = ["--hotel", HOTEL, ...DATES, "--room", "2"];

  it("FORTRIP_CURRENCY is the default of search and offers", () => {
    const env = { FORTRIP_CURRENCY: " cny " };
    assert.equal(body("hotels search", SEARCH, env).currency, "CNY");
    assert.equal(body("hotels offers", OFFERS, env).currency, "CNY");
  });

  it("--currency beats --body, which beats the environment", () => {
    const env = { FORTRIP_CURRENCY: "CNY" };
    assert.equal(body("hotels search", [...SEARCH, "--currency", "usd"], env).currency, "USD");
    assert.equal(
      body("hotels search", [...SEARCH, "--body", '{"currency":"USD"}'], env).currency,
      "USD",
    );
  });

  it("the price bound is in the request's currency: --currency, --body, the environment, else USD", () => {
    const price = (argv: string[], env: NodeJS.ProcessEnv = {}) =>
      (
        body("hotels search", [...argv, ...STAY, "--room", "2", "--price-max-per-room-night", "600"], env)
          .filters as { price: { maxPerRoomNight: unknown } }
      ).price.maxPerRoomNight;
    const at = (currency: string) => ({ amount: "600", currency });
    assert.deepEqual(price([...SEARCH, "--currency", "CNY"]), at("CNY"));
    assert.deepEqual(price([...SEARCH, "--currency", "EUR"]), at("EUR"));
    assert.deepEqual(price([...SEARCH, "--currency", "cny"], { FORTRIP_CURRENCY: "USD" }), at("CNY"));
    assert.deepEqual(price([...SEARCH, "--body", '{"currency":"CNY"}'], { FORTRIP_CURRENCY: "USD" }), at("CNY"));
    assert.deepEqual(price(SEARCH, { FORTRIP_CURRENCY: " cny " }), at("CNY"));
    assert.deepEqual(price(SEARCH), at("USD"));
  });

  it("a --body currency is upper-cased like --currency, and so is the price bound's", () => {
    const sent = body("hotels search", [...SEARCH, ...STAY, "--room", "2", "--body", '{"currency":"cny"}', "--price-max-per-room-night", "100"]);
    assert.equal(sent.currency, "CNY");
    assert.deepEqual((sent.filters as { price: { maxPerRoomNight: unknown } }).price.maxPerRoomNight, {
      amount: "100",
      currency: "CNY",
    });
  });

  it("--display-currency is gone", () => {
    assert.throws(() => parse("hotels search", [...SEARCH, "--display-currency", "cny"]), isUsage);
    assert.throws(() => parse("hotels offers", [...OFFERS, "--display-currency", "cny"]), isUsage);
  });

  it("esims search takes one too", () => {
    const ESIMS = ["--country", "DE"];
    assert.equal(body("esims search", [...ESIMS, "--currency", "cny"]).currency, "CNY");
    assert.equal(body("esims search", ESIMS, { FORTRIP_CURRENCY: "eur" }).currency, "EUR");
    assert.equal("currency" in body("esims search", ESIMS), false);
  });

  it("a blank FORTRIP_CURRENCY sets nothing", () => {
    assert.equal("currency" in body("hotels search", SEARCH, { FORTRIP_CURRENCY: " " }), false);
  });

  it("an unknown currency is refused, not sent, naming the variable when it came from there", () => {
    assert.deepEqual(issuesOf(() => body("hotels search", SEARCH, { FORTRIP_CURRENCY: "NZD" })), [
      {
        pointer: "/currency",
        message: "FORTRIP_CURRENCY: currency must be one of: USD, EUR, GBP, AUD, CAD, CHF, SGD, HKD, TWD, JPY, KRW, INR, AED, SAR, CNY",
      },
    ]);
    assert.deepEqual(issuesOf(() => body("hotels offers", OFFERS, { FORTRIP_CURRENCY: "nzd" })), [
      {
        pointer: "/currency",
        message: "FORTRIP_CURRENCY: currency must be one of: USD, EUR, GBP, AUD, CAD, CHF, SGD, HKD, TWD, JPY, KRW, INR, AED, SAR, CNY",
      },
    ]);
    // From a flag, it is the flag's own value: the variable isn't named.
    for (const argv of [["--currency", ""], ["--currency", "NZD"]]) {
      const issues = issuesOf(() =>
        body("hotels search", [...SEARCH, ...argv], { FORTRIP_CURRENCY: "CNY" }),
      );
      assert.deepEqual(issues, [
        { pointer: "/currency", message: "--currency: currency must be one of: USD, EUR, GBP, AUD, CAD, CHF, SGD, HKD, TWD, JPY, KRW, INR, AED, SAR, CNY" },
      ]);
    }
  });

  it("orders never take one: they are charged in the currency of their offer", () => {
    const sent = body("orders create", ["--offer", OFFER, "--guest", "1:A:B", ...CONTACT], {
      FORTRIP_CURRENCY: "CNY",
    });
    assert.equal("currency" in sent, false);
    assert.throws(
      () => parse("orders create", ["--offer", OFFER, "--guest", "1:A:B", ...CONTACT, "--currency", "CNY"]),
      isUsage,
    );
  });
});

/*
 * Every command an order's text gives on the CLI is the whole command, with the order's own id
 * and figure in it: read back from the contract's text of every order fixture and parsed here
 * as the CLI parses a command line.
 */
describe("every command an order's text gives parses as typed", () => {
  const dir = new URL("../../contract/test/fixtures/v1/", import.meta.url);
  const fixtures = readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => [file, JSON.parse(readFileSync(new URL(file, dir), "utf8"))] as const);

  it("the Cancel line's and the pay line's commands, in every order fixture", () => {
    let cancels = 0;
    let pays = 0;
    for (const [file, fixture] of fixtures) {
      if (!["create_order", "get_order", "list_orders", "cancel_order", "pay_order"].includes(fixture.tool)) continue;
      // A page of orders gives none: `orders get` shows an order in full.
      const orders = (fixture.tool === "list_orders" ? [] : [fixture.data]) as Record<string, any>[];
      const lines = renderToolResult(fixture.tool as RenderedTool, fixture.data, "cli")
        .split("\n")
        .filter((line) => /^(?:Cancel(?: the whole order)?|Pay without the link): /.test(line));
      const typed = lines.flatMap((line) => [...line.matchAll(/`(fortrip orders (cancel|pay) [^`]+)`/g)].map((m) => m[1] as string));
      const expected = orders.flatMap((o) => [
        ...(o.payment.tokenRequest ? [`fortrip orders pay ${o.orderId} --token <spt_…> --total ${o.total.amount}`] : []),
        // One command cancels any order: an unpaid one's penalty is the 0 the order holds.
        ...(o.cancel.blockedBy === null ? [`fortrip orders cancel ${o.orderId} --max-penalty ${o.cancel.penalty.amount} --expected-status ${o.status}`] : []),
      ]);
      assert.deepEqual(typed, expected, file);
      for (const line of typed) {
        const [, , name, ...argv] = line.replace("<spt_…>", "spt_1TestToken0123456789").split(" ");
        const request = parse(`orders ${name}`, argv);
        assert.equal(request.method, "POST", line);
        const orderId = argv[0] as string;
        assert.equal(request.path, name === "pay" ? `/v1/orders/${orderId}/pay` : `/v1/orders/${orderId}/cancel`, line);
        if (name === "pay") pays++;
        else cancels++;
      }
    }
    assert.ok(cancels >= 7 && pays >= 1, `${cancels} cancels, ${pays} pays`);
  });
});

describe("parseOptions", () => {
  it("reads a command's options and positionals from its spec", () => {
    const login = parseOptions(command("login"), ["--no-browser"]);
    assert.equal(login.values["no-browser"], true);
    assert.equal(parseOptions(command("login"), []).values["no-browser"], undefined);
    assert.deepEqual(parseOptions(command("hotels get"), ["h1"]).positionals, ["h1"]);
  });

  it("refuses what the spec doesn't declare", () => {
    for (const [name, argv] of [
      ["login", ["--browser"]],
      ["logout", ["--no-browser"]],
      ["whoami", ["now"]],
    ] as const) {
      assert.throws(() => parseOptions(command(name), [...argv]), isUsage, `${name} ${argv}`);
    }
  });

  for (const [name, flag] of [
    ["hotels offers", "--check-in"],
    ["hotels offers", "--check-out"],
    ["orders create", "--first-name"],
    ["orders create", "--last-name"],
    ["orders pay", "--method"],
    ["hotels get", "--rooms"],
    ["orders cancel", "--close"],
  ] as const) {
    it(`${flag} on ${name} reads as any unknown flag`, () => {
      assert.throws(
        () => parseOptions(command(name), [flag]),
        (error) => isUsage(error) && (error as Error).message.startsWith(`Unknown option '${flag}'`),
      );
    });
  }

  it("after -- a flag is an argument", () => {
    assert.deepEqual(parseOptions(command("hotels get"), ["--", "--rooms"]).positionals, ["--rooms"]);
  });
});

describe("hotels price-match", () => {
  it("needs --site, and refuses before sending what the contract refuses", () => {
    assert.deepEqual(issuesOf(() => parse("hotels price-match", [OFFER])), [{ pointer: "/site", message: "--site is required" }]);
    assert.deepEqual(issuesOf(() => parse("hotels price-match", [OFFER, "--site", "A site", "--link", "http://example.com"])), [
      { pointer: "/link", message: "--link: link must be an https URL of at most 2048 characters" },
    ]);
    assert.deepEqual(issuesOf(() => parse("hotels price-match", [OFFER, "--site", "A site", "--seen-total", "3,20"])), [
      { pointer: "/seenTotal/amount", message: "--seen-total: amount must be a decimal string such as 132.40, of at most 16 characters" },
    ]);
    assert.equal(issuesOf(() => parse("hotels price-match", [OFFER, "--site", "A site", "--seen-total", "1".repeat(17)]))[0]?.pointer, "/seenTotal/amount");
    assert.equal(issuesOf(() => parse("hotels price-match", [OFFER, "--site", "   "]))[0]?.pointer, "/site");
    // A currency alone is not a total seen.
    assert.equal(issuesOf(() => parse("hotels price-match", [OFFER, "--site", "A site", "--seen-currency", "EUR"]))[0]?.pointer, "/seenTotal/amount");
  });

  it("price-match-status takes a priceMatchId", () => {
    assert.deepEqual(issuesOf(() => parse("hotels price-match-status", [ORDER])), [
      { pointer: "/path/priceMatchId", message: "<priceMatchId>: priceMatchId must be clm_ followed by letters or digits" },
    ]);
  });

  // The commands a price match's text gives on the CLI parse as typed.
  it("the commands of a price match's text parse as the CLI parses them", () => {
    const dir = new URL("../../contract/test/fixtures/v1/", import.meta.url);
    let found = 0;
    for (const file of readdirSync(dir).filter((f) => f.startsWith("price-match-") && f.endsWith(".json"))) {
      const fixture = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
      const text = renderToolResult(fixture.tool as RenderedTool, fixture.data, "cli");
      for (const [, line] of text.matchAll(/`(fortrip hotels price-match-status [^`]+)`/g)) {
        const [, , name, ...argv] = (line as string).split(" ");
        assert.equal(parse(`hotels ${name}`, argv).path, `/v1/price-matches/${fixture.data.priceMatchId}`, file);
        found++;
      }
      for (const [, line] of text.matchAll(/`(fortrip orders create [^`]+)`/g)) {
        const [, , , ...argv] = (line as string).split(" ");
        const body = parse("orders create", [...argv, "--guest", "1:John:Smith", ...CONTACT]).body as Record<string, any>;
        assert.equal(body.items[0].offerId, fixture.data.offerId, file);
        found++;
      }
    }
    assert.equal(found, 4);
  });
});

describe("prices watch", () => {
  it("takes an offer or a watch to stop, never both", () => {
    assert.deepEqual(issuesOf(() => parse("prices watch", ["--offer", OFFER, "--stop", WATCH])), [
      { pointer: "/stop", message: "--stop: offerId starts a watch and stop ends one: send one of them, or neither to list the watches" },
    ]);
    assert.equal(issuesOf(() => parse("prices watch", ["--stop", OFFER]))[0]?.pointer, "/stop");
  });

  // A drop's text gives the command that prices the room again.
  it("the command in a watch's text parses as the CLI parses it", () => {
    const fixture = JSON.parse(readFileSync(new URL("../../contract/test/fixtures/v1/price-watch-listed.json", import.meta.url), "utf8"));
    const text = renderToolResult("watch_price", fixture.data, "cli");
    const lines = [...text.matchAll(/`(fortrip hotels offers [^`]+)`/g)].map(([, line]) => line as string);
    assert.equal(lines.length, 1);
    const [, , , ...argv] = lines[0]!.split(" ");
    const { hotelId, stay: { checkIn, checkOut, rooms }, roomTypeId } = fixture.data.watches[1].hotel;
    assert.deepEqual(parse("hotels offers", argv).body, { hotelIds: [hotelId], dates: [{ checkIn, checkOut }], rooms, roomTypeIds: [roomTypeId], currency: "USD" });
  });
});
