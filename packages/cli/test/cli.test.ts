import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { promisify } from "node:util";

import {
  addIsoDateDays,
  API,
  COMMAND_GROUPS,
  COMMANDS,
  commandInvocation,
  type CommandSpec,
  ERROR_CODES,
  errorEnvelope,
  GLOBAL_FLAGS,
  order as orderSchema,
  type RenderedTool,
  renderError,
  renderToolResult,
  strictOutput,
} from "@fortrip/agent-contract";

import { EXIT } from "../src/exit-codes.ts";

const run = promisify(execFile);

/** What the fake API answers next, and every request it has received. */
let reply: { status: number; body: unknown; headers?: Record<string, string> };
/** Answers for the next requests, in order; `reply` answers the rest. */
let replies: (typeof reply)[];
let requests: { method?: string; url?: string; authorization?: string; userAgent?: string; body: unknown }[];
let server: Server;
let apiUrl: string;

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        userAgent: req.headers["user-agent"],
        body: raw ? JSON.parse(raw) : undefined,
      });
      const answer = replies.shift() ?? reply;
      res.writeHead(answer.status, { "content-type": "application/json", ...answer.headers });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => {
  requests = [];
  replies = [];
  reply = { status: 200, body: {} };
});

const TOKEN = `fth_${"x".repeat(43)}`;

/** A preload that makes the spawned CLI's stdout a 200-column TTY. */
const WIDE_TTY = "data:text/javascript,Object.assign(process.stdout,{isTTY:true,columns:200})";

async function cli(args: string[], extraEnv: NodeJS.ProcessEnv = {}, preload: string[] = []) {
  const env = {
    ...process.env,
    FORTRIP_API_URL: apiUrl,
    FORTRIP_TOKEN: TOKEN,
    FORTRIP_CURRENCY: "",
    XDG_CONFIG_HOME: await mkdtemp(join(tmpdir(), "fortrip-cli-")),
    ...extraEnv,
  };
  const imports = [...preload, "tsx"].flatMap((module) => ["--import", module]);
  return run(process.execPath, [...imports, "src/cli.ts", ...args], { env }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
}

/** A synthetic v1 answer from the contract's render fixtures. */
async function fixture(name: string): Promise<{ tool: RenderedTool; data: unknown }> {
  return JSON.parse(
    await readFile(new URL(`../../contract/test/fixtures/v1/${name}.json`, import.meta.url), "utf8"),
  );
}

async function errorFixture(name: string): Promise<{ status: number; envelope: unknown }> {
  return JSON.parse(
    await readFile(new URL(`../../contract/test/fixtures/v1/${name}.json`, import.meta.url), "utf8"),
  );
}

const today = new Date().toISOString().slice(0, 10);
const STAY = ["--check-in", addIsoDateDays(today, 30), "--check-out", addIsoDateDays(today, 32)];
const HOTEL = `htl_${"a1".repeat(10)}`;
const OFFER = `off_${"c3".repeat(10)}`;
const ORDER = `ord_${"d4".repeat(10)}`;

const SEARCH = ["hotels", "search", "--place-name", "Bangkok", "--country", "TH", ...STAY, "--room", "2"];
const OFFERS = ["hotels", "offers", "--hotel", HOTEL, ...STAY, "--room", "2:6", "--room", "2:6"];
const BOOK = [
  ...["orders", "create", "--offer", OFFER, "--guest", "1:John:Smith"],
  ...["--name", "John Smith", "--email", "john@example.com"],
  ...["--phone", "+8613800000000"],
];

describe("requests", () => {
  it("each command sends its method, path and body with the token", async () => {
    for (const [args, method, url] of [
      [SEARCH, "POST", "/v1/hotels/search"],
      [["hotels", "get", HOTEL, "--room-types"], "GET", `/v1/hotels/${HOTEL}?include=roomTypes`],
      [OFFERS, "POST", "/v1/hotels/offers"],
      [BOOK, "POST", "/v1/orders"],
      [["orders", "get", ORDER], "GET", `/v1/orders/${ORDER}`],
      [["orders", "list", "--limit", "5"], "GET", "/v1/orders?limit=5"],
      [["orders", "cancel", ORDER, "--max-penalty", "12.5"], "POST", `/v1/orders/${ORDER}/cancel`],
      [["orders", "pay", ORDER, "--token", "spt_1TestToken0123456789", "--total", "125.00"], "POST", `/v1/orders/${ORDER}/pay`],
    ] as const) {
      requests = [];
      // orders pay and orders cancel read the order for its currency first, then post.
      const pays = args[1] === "pay" || args[1] === "cancel";
      const read = args[1] === "pay" ? "order-awaiting-payment" : "order-confirmed";
      if (pays) replies = [{ status: 200, body: (await fixture(read)).data }, reply];
      const { code, stderr } = await cli([...args]);
      assert.equal(code, 0, `${args.join(" ")}: ${stderr}`);
      assert.equal(requests.length, pays ? 2 : 1, args.join(" "));
      if (pays) assert.equal(requests[0]?.method, "GET", args.join(" "));
      const sent = requests[pays ? 1 : 0];
      assert.equal(sent?.method, method, args.join(" "));
      assert.equal(sent?.url, url, args.join(" "));
      assert.equal(sent?.authorization, `Bearer ${TOKEN}`);
      assert.equal(sent?.body === undefined, method === "GET", args.join(" "));
    }
  });

  it("hotels offers --room-type sends the room type ids, and prints the room type list", async () => {
    const { tool, data } = await fixture("offers-named-room-type-empty");
    reply = { status: 200, body: data };
    const ids = [`rmt_${"e5".repeat(10)}`, `rmt_${"f6".repeat(10)}`];
    const { code, stdout, stderr } = await cli([...OFFERS, "--room-type", ids[0]!, "--room-type", ids[1]!]);
    assert.equal(code, 0, stderr);
    assert.deepEqual((requests[0]?.body as { roomTypeIds?: string[] }).roomTypeIds, ids);
    assert.equal(stdout, `${renderToolResult(tool, data, "cli")}\n`);
    assert.match(stdout, /Room type rmt_/);
  });

  it("orders cancel posts only the penalty the user agreed to, in the order's currency, the order in the path", async () => {
    replies = [{ status: 200, body: (await fixture("order-confirmed")).data }, reply];
    const { code, stderr } = await cli(["orders", "cancel", ORDER, "--max-penalty", "12.5"]);
    assert.equal(code, 0, stderr);
    assert.equal(requests.length, 2);
    assert.equal(requests[1]?.url, API.orderCancel(ORDER));
    assert.deepEqual(requests[1]?.body, { maximumPenalty: { amount: "12.5", currency: "USD" } });
  });

  it("orders cancel --max-penalty takes cancel.penalty's currency, else the total's, else sends nothing", async () => {
    const order = structuredClone((await fixture("order-confirmed")).data) as Record<string, any>;
    order.cancel.penalty = { amount: "12.50", currency: "CNY" };
    order.total = { amount: "880.00", currency: "CNY" };
    replies = [{ status: 200, body: order }, reply];
    const cny = await cli(["orders", "cancel", ORDER, "--max-penalty", "12.50"]);
    assert.equal(cny.code, 0, cny.stderr);
    assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`GET ${API.order(ORDER)}`, `POST ${API.orderCancel(ORDER)}`]);
    assert.deepEqual(requests[1]?.body, { maximumPenalty: { amount: "12.50", currency: "CNY" } });

    requests = [];
    order.cancel = { action: null, blockedBy: "confirming", penalty: null, refund: null };
    replies = [{ status: 200, body: order }, reply];
    assert.equal((await cli(["orders", "cancel", ORDER, "--max-penalty", "12.50"])).code, 0);
    assert.deepEqual(requests[1]?.body, { maximumPenalty: { amount: "12.50", currency: "CNY" } });

    requests = [];
    delete order.total.currency;
    replies = [{ status: 200, body: order }, reply];
    const none = await cli(["orders", "cancel", ORDER, "--max-penalty", "12.50"]);
    assert.equal(none.code, 1);
    assert.equal(none.stderr, `Error: Not sent: the order ${ORDER} has no currency to send the penalty in.\n`);
    assert.deepEqual(requests.map((r) => r.method), ["GET"]);
  });

  it("orders cancel --max-penalty on a confirmed order in another currency posts the penalty in that currency", async () => {
    const order = structuredClone((await fixture("order-confirmed")).data) as Record<string, any>;
    order.cancel.penalty = { amount: "12.50", currency: "EUR" };
    order.total = { amount: "880.00", currency: "EUR" };
    replies = [{ status: 200, body: order }, reply];
    const { code, stderr } = await cli(["orders", "cancel", ORDER, "--max-penalty", "12.50"]);
    assert.equal(code, 0, stderr);
    assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`GET ${API.order(ORDER)}`, `POST ${API.orderCancel(ORDER)}`]);
    assert.deepEqual(requests[1]?.body, { maximumPenalty: { amount: "12.50", currency: "EUR" } });
  });

  it("orders cancel --close with --max-penalty exits 2 and sends nothing", async () => {
    const { code, stderr } = await cli(["orders", "cancel", ORDER, "--close", "--max-penalty", "0.00"]);
    assert.equal(code, 2);
    assert.match(stderr, /--close/);
    assert.match(stderr, /--max-penalty/);
    assert.equal(requests.length, 0);
  });

  /*
   * Without a mode flag the command line is incomplete, and that is all it is: exit 2, nothing
   * read and nothing sent, the same sentence as text and in --json. What the order allows is
   * on its Cancel line, which `orders get` prints with the command to run.
   */
  it("orders cancel without --max-penalty or --close is refused as it stands: exit 2, nothing read or sent, text and --json alike", async () => {
    const message = `fortrip orders cancel needs exactly one of --max-penalty <amount>, to cancel a paid order for the penalty the user agreed to, and --close, to close an unpaid one. Nothing was sent. \`fortrip orders get ${ORDER}\` shows which applies, on the order's Cancel line, with the command to run.`;
    for (const name of ["order-confirmed", "order-awaiting-payment", "order-stay-started"]) {
      requests = [];
      reply = { status: 200, body: (await fixture(name)).data };
      const text = await cli(["orders", "cancel", ORDER]);
      assert.equal(text.code, 2, name);
      assert.equal(text.stdout, "");
      assert.equal(text.stderr, `Error: ${message}\n`);
      const json = await cli(["orders", "cancel", ORDER, "--json"]);
      assert.equal(json.code, 2, name);
      assert.equal(json.stdout, "");
      const { error, ...beside } = JSON.parse(json.stderr);
      assert.deepEqual(beside, {});
      assert.deepEqual({ ...error, requestId: "" }, { code: "invalid_request", message, retryable: false, requestId: "", details: { issues: [] } });
      // One line, and nothing of the order in it.
      assert.doesNotMatch(error.message, /\n|Hotel|Cancel: /);
      assert.equal(requests.length, 0, name);
    }
  });

  /** What the service answers a mode that does not fit the order, made from the order read. */
  const notCancellable = (cancel: unknown) => ({
    error: {
      code: "order_not_cancellable",
      message: "The order can't be cancelled or closed the way that was asked, and nothing was sent.",
      retryable: false,
      requestId: "local_0",
      details: { orderId: ORDER, cancel },
    },
  });

  /*
   * The other mode's order (--max-penalty on one that can be closed, --close on one that can
   * be cancelled) is refused as the service refuses it (order_not_cancellable, exit 1), from
   * the order's own cancel state and without sending: the same error as text and in --json,
   * with the command for the mode that applies.
   */
  it("the other mode's order is refused as order_not_cancellable: exit 1, nothing posted, text and --json alike", async () => {
    const cases: [string, string[], RegExp][] = [
      ["order-awaiting-payment", ["--max-penalty", "0.00"], new RegExp(`^Cancel: can be closed now, .* \\(run \`fortrip orders cancel ${ORDER} --close\`\\)$`, "m")],
      ["order-confirmed", ["--close"], new RegExp(`^Cancel: can cancel now: penalty USD 120\\.00, refund USD 246\\.00 \\(only after the user's yes: run \`fortrip orders cancel ${ORDER} --max-penalty 120\\.00\`\\)$`, "m")],
    ];
    for (const [name, mode, says] of cases) {
      requests = [];
      const { data } = await fixture(name);
      reply = { status: 200, body: data };
      const envelope = notCancellable((data as { cancel: unknown }).cancel);
      strictOutput(errorEnvelope).parse(envelope);
      const text = await cli(["orders", "cancel", ORDER, ...mode]);
      assert.equal(text.code, 1, name);
      assert.equal(text.stdout, "");
      assert.equal(text.stderr.replace(/local_[0-9a-f]+/, "local_0"), `${renderError(envelope, undefined, "cli")}\n`, name);
      assert.match(text.stderr, says, name);
      assert.doesNotMatch(text.stderr, /<orderId>|cancel\.penalty/, name);
      const json = await cli(["orders", "cancel", ORDER, ...mode, "--json"]);
      assert.equal(json.code, 1, name);
      const sent = JSON.parse(json.stderr);
      assert.match(sent.error.requestId, /^local_[0-9a-f]+$/);
      assert.deepEqual({ error: { ...sent.error, requestId: "local_0" } }, envelope, name);
      assert.deepEqual(requests.map((r) => r.method), ["GET", "GET"], name);
    }
  });

  it("the other mode's order whose cancel state doesn't read whole is not sent: exit 1", async () => {
    const order = { ...((await fixture("order-awaiting-payment")).data as Record<string, unknown>), cancel: { action: "cancel" } };
    reply = { status: 200, body: order };
    const { code, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
    assert.equal(code, 1);
    assert.equal(stderr, `Error: Not sent: order ${ORDER} doesn't show what can be done to it now. Read it with \`fortrip orders get ${ORDER}\`.\n`);
    assert.deepEqual(requests.map((r) => r.method), ["GET"]);
  });

  it("orders cancel --close closes an unpaid order: one read, then the close", async () => {
    const { data } = await fixture("order-awaiting-payment");
    const closed = structuredClone(data) as Record<string, any>;
    closed.status = "closed";
    closed.payment.url = null;
    closed.payment.expiresAt = null;
    closed.cancel = { action: null, blockedBy: "closed", penalty: null, refund: null };
    replies = [{ status: 200, body: data }, { status: 200, body: closed }];
    const { code, stdout, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
    assert.equal(code, 0, stderr);
    assert.equal(stdout, `${renderToolResult("cancel_order", closed, "cli")}\n`);
    assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`GET ${API.order(ORDER)}`, `POST ${API.orderCancel(ORDER)}`]);
    assert.deepEqual(requests[1]?.body, { close: true });
  });

  // A payment that starts between the read and the close: the service answers
  // order_not_cancellable with the order's cancel, never payment_in_progress.
  it("orders cancel --close on an order whose payment began after the read prints order_not_cancellable and exits 1", async () => {
    const { data } = await fixture("order-awaiting-payment");
    const envelope = {
      error: {
        code: "order_not_cancellable",
        message: "This order can be neither cancelled nor closed now.",
        retryable: false,
        requestId: "req_1",
        details: { orderId: ORDER, cancel: { action: null, blockedBy: "payment_in_progress", penalty: null, refund: null } },
      },
    };
    strictOutput(errorEnvelope).parse(envelope);
    replies = [{ status: 200, body: data }, { status: 409, body: envelope }];
    const { code, stdout, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, `${renderError(envelope, undefined, "cli")}\n`);
    assert.ok(stderr.includes("\nThis order can be neither cancelled nor closed now: a payment is under way; read the order again shortly.\n"), stderr);
    assert.equal(requests.length, 2);
  });

  it("orders cancel --close on an order already closed, or expired, prints it and exits 0, closing nothing", async () => {
    for (const ended of ["closed", "expired"] as const) {
      requests = [];
      const order = structuredClone((await fixture("order-awaiting-payment")).data) as Record<string, any>;
      order.status = ended;
      order.payment.url = null;
      order.payment.expiresAt = null;
      order.cancel = { action: null, blockedBy: ended, penalty: null, refund: null };
      strictOutput(orderSchema).parse(order);
      reply = { status: 200, body: order };
      const { code, stdout, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
      assert.equal(code, 0, stderr);
      assert.equal(stdout, `${renderToolResult("cancel_order", order, "cli")}\n`);
      assert.deepEqual(requests.map((r) => r.method), ["GET"], ended);
    }
  });

  // Only the other mode's order is refused here. What blocks an order can
  // pass between the read and the close, and an action this version does not
  // know is not guessed at: such an order is sent, and the service answers.
  it("orders cancel --close on an order that shows no action, or one this version doesn't know, is sent and the service answers", async () => {
    const order = structuredClone((await fixture("order-awaiting-payment")).data) as Record<string, any>;
    for (const [action, blockedBy, why] of [
      [null, "payment_in_progress", "a payment is under way; read the order again shortly"],
      ["a_later_action", null, null],
    ] as const) {
      requests = [];
      order.cancel = { action, blockedBy, penalty: null, refund: null };
      const envelope = {
        error: {
          code: "order_not_cancellable",
          message: "This order can be neither cancelled nor closed now.",
          retryable: false,
          requestId: "req_1",
          details: { orderId: ORDER, cancel: { action: null, blockedBy: blockedBy ?? "needs_attention", penalty: null, refund: null } },
        },
      };
      strictOutput(errorEnvelope).parse(envelope);
      replies = [{ status: 200, body: order }, { status: 409, body: envelope }];
      const { code, stdout, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
      assert.equal(code, 1, String(blockedBy));
      assert.equal(stdout, "");
      assert.equal(stderr, `${renderError(envelope, undefined, "cli")}\n`);
      if (why) assert.ok(stderr.includes(`\nThis order can be neither cancelled nor closed now: ${why}.\n`), stderr);
      assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`GET ${API.order(ORDER)}`, `POST ${API.orderCancel(ORDER)}`]);
      assert.deepEqual(requests[1]?.body, { close: true });
    }
  });

  // 6.0: a mode that doesn't fit the order's state is refused with the
  // order's cancel as it is now; nothing is closed or cancelled by the other.
  it("orders cancel --close answered order_not_cancellable (paid meanwhile) exits 1 with the action that applies, and closes nothing", async () => {
    const { data } = await fixture("order-awaiting-payment");
    const { cancel } = (await fixture("order-confirmed")).data as { cancel: { action: string } };
    assert.equal(cancel.action, "cancel");
    const envelope = {
      error: {
        code: "order_not_cancellable",
        message: "This order is paid: cancel it under its terms with maximumPenalty.",
        retryable: false,
        requestId: "req_1",
        details: { orderId: ORDER, cancel },
      },
    };
    strictOutput(errorEnvelope).parse(envelope);
    replies = [{ status: 200, body: data }, { status: 409, body: envelope }];
    const { code, stdout, stderr } = await cli(["orders", "cancel", ORDER, "--close"]);
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, `${renderError(envelope, undefined, "cli")}\n`);
    // The order's Cancel line, with its penalty, its refund and the command that cancels: never --close again.
    assert.match(stderr, /^This order is paid, so it is cancelled under its terms, not closed\. Its Cancel line now:$/m);
    assert.match(
      stderr,
      new RegExp(`^Cancel: can cancel now: penalty USD 120\\.00, refund USD 246\\.00 \\(only after the user's yes: run \`fortrip orders cancel ${ORDER} --max-penalty 120\\.00\`\\)$`, "m"),
    );
    assert.doesNotMatch(stderr, /<orderId>/);
    assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [`GET ${API.order(ORDER)}`, `POST ${API.orderCancel(ORDER)}`]);
    assert.deepEqual(requests[1]?.body, { close: true });
  });

  it("orders cancel sends nothing for a bad order id, and passes on the read's error", async () => {
    for (const mode of [[], ["--close"], ["--max-penalty", "1.00"]]) {
      const bad = await cli(["orders", "cancel", "ao_1", ...mode]);
      assert.equal(bad.code, 2, mode.join(" "));
      assert.match(bad.stderr, /^- <orderId>: orderId must be ord_ followed by 20 letters or digits$/m, mode.join(" "));
      assert.equal(requests.length, 0);
    }
    reply = {
      status: 404,
      body: { error: { code: "not_found", message: "No such order.", retryable: false, requestId: "req_1" } },
    };
    const missing = await cli(["orders", "cancel", ORDER, "--close"]);
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /^Error not_found/);
  });

  it("words a not_found for the price-match command that got it", async () => {
    reply = {
      status: 404,
      body: { error: { code: "not_found", message: "No such price match.", retryable: false, requestId: "req_1" } },
    };
    const claim = await cli(["hotels", "price-match-status", `clm_${"e5".repeat(10)}`]);
    assert.equal(claim.code, 1);
    assert.match(claim.stderr, /^Error not_found: no such price match for this user\.$/m);
    const offer = await cli(["hotels", "price-match", OFFER, "--site", "A site"]);
    assert.equal(offer.code, 1);
    assert.match(offer.stderr, /^Error not_found: no such offer\.$/m);
    const order = await cli(["orders", "get", ORDER]);
    assert.match(order.stderr, /^Error not_found: no such hotel, or no such order for this user\.$/m);
  });

  it("hotels search posts the contract's body", async () => {
    await cli(SEARCH);
    assert.equal(requests[0]?.url, API.hotelSearch);
    assert.deepEqual(requests[0]?.body, {
      destination: { kind: "place_name", name: "Bangkok", countryCode: "TH" },
      stay: {
        checkIn: STAY[1],
        checkOut: STAY[3],
        rooms: [{ adults: 2, childrenAges: [] }],
      },
    });
  });

  it("FORTRIP_CURRENCY is the default currency", async () => {
    await cli(OFFERS, { FORTRIP_CURRENCY: "cny" });
    assert.equal((requests[0]?.body as { currency?: string }).currency, "CNY");
  });

  it("FORTRIP_API_URL may carry a path prefix, which every path follows", async () => {
    for (const prefix of ["/api/public", "/api/public/"]) {
      requests = [];
      const { code, stderr } = await cli(SEARCH, { FORTRIP_API_URL: `${apiUrl}${prefix}` });
      assert.equal(code, 0, stderr);
      assert.equal(requests[0]?.url, "/api/public/v1/hotels/search");
    }
  });

  it("a request the contract refuses exits 2 and sends nothing", async () => {
    const { code, stdout, stderr } = await cli(["hotels", "offers", "--hotel", "266000", ...STAY, "--room", "2"]);
    assert.equal(code, 2);
    assert.equal(stdout, "");
    assert.equal(
      stderr,
      [
        "Error: Not sent: fortrip hotels offers was given an invalid request.",
        "- --hotel: hotelId must be htl_ followed by 20 letters or digits",
        "",
      ].join("\n"),
    );
    // With --json the issue is the API's, pointer and message, and the message names the flag.
    const json = JSON.parse((await cli(["hotels", "offers", "--hotel", "1", ...STAY, "--room", "2", "--json"])).stderr);
    assert.deepEqual(json.error.details.issues, [
      { pointer: "/hotelIds/0", message: "--hotel: hotelId must be htl_ followed by 20 letters or digits" },
    ]);
    assert.equal(requests.length, 0);
  });

  // A value sent in --body is told by its pointer, as the API tells it, with the contract's hint.
  it("a --body the contract refuses names pointers, and where a misplaced key belongs", async () => {
    const body = JSON.stringify({ offerId: OFFER, items: [{ hotel: { rooms: [{ guests: [{ firstName: "A", lastName: "B" }] }] } }] });
    const { code, stderr } = await cli(["orders", "create", "--body", body, "--name", "A B", "--email", "a@b.co", "--phone", "+8613800000000"]);
    assert.equal(code, 2);
    assert.equal(
      stderr,
      [
        "Error: Not sent: fortrip orders create was given an invalid request.",
        "- Field /items/0/offerId: offerId must be off_ followed by 20 letters or digits",
        "- Field /offerId: Unknown field: offerId (belongs at /items/0/offerId)",
        "",
      ].join("\n"),
    );
    assert.equal(requests.length, 0);
  });

  it("orders pay without --token exits 2 and sends nothing", async () => {
    const { code, stdout, stderr } = await cli(["orders", "pay", ORDER, "--total", "125.00"]);
    assert.equal(code, 2);
    assert.equal(stdout, "");
    assert.equal(
      stderr,
      [
        "Error: Not sent: fortrip orders pay was given an invalid request.",
        "- --token is required",
        "",
      ].join("\n"),
    );
    assert.equal(requests.length, 0);
  });

  it("orders pay reads the order, then pays its total in USD", async () => {
    const { data } = await fixture("order-awaiting-payment");
    replies = [{ status: 200, body: data }, { status: 200, body: {} }];
    const { code, stderr } = await cli(["orders", "pay", ORDER, "--total", "365.00", "--token", "spt_abc"]);
    assert.equal(code, 0, stderr);
    assert.equal(requests.length, 2);
    assert.equal(requests[0]?.method, "GET");
    assert.equal(requests[0]?.url, API.order(ORDER));
    assert.equal(requests[1]?.method, "POST");
    assert.equal(requests[1]?.url, `/v1/orders/${ORDER}/pay`);
    assert.deepEqual(requests[1]?.body, {
      sharedPaymentToken: "spt_abc",
      total: { amount: "365.00", currency: "USD" },
    });
  });

  // A token pays a USD order only: an order in another currency is not sent, and the message
  // names what the order's text shows (its Total, its payment link), never a JSON path.
  it("orders pay on an order that is not in USD exits 1, posts nothing, and points at the payment link", async () => {
    const { data } = await fixture("order-awaiting-payment");
    for (const currency of ["CNY", "EUR"]) {
      requests = [];
      const order = structuredClone(data) as { total: Record<string, unknown> };
      order.total = { amount: "880.00", currency };
      replies = [{ status: 200, body: order }, { status: 200, body: {} }];
      const { code, stdout, stderr } = await cli(["orders", "pay", ORDER, "--total", "880.00", "--token", "spt_abc"]);
      assert.equal(code, 1, currency);
      assert.equal(stdout, "");
      assert.equal(
        stderr,
        `Error: Not sent: order ${ORDER} is not in USD, and a token pays a USD order only. The user pays by the order's payment link: \`fortrip orders get ${ORDER}\` shows it.\n`,
      );
      assert.deepEqual(requests.map((request) => request.method), ["GET"], currency);
    }
  });

  it("orders pay with a bad --token exits 2 before reading the order", async () => {
    const { code } = await cli(["orders", "pay", ORDER, "--total", "880.00", "--token", "tok_1"]);
    assert.equal(code, 2);
    assert.equal(requests.length, 0);
  });

  it("orders pay on an order that shows no total exits 1 and posts nothing", async () => {
    replies = [{ status: 200, body: { id: ORDER } }, { status: 200, body: {} }];
    const { code, stderr } = await cli(["orders", "pay", ORDER, "--total", "880.00", "--token", "spt_abc"]);
    assert.equal(code, 1);
    assert.equal(stderr, `Error: Not sent: order ${ORDER} shows no total to pay. Read it with \`fortrip orders get ${ORDER}\`.\n`);
    assert.doesNotMatch(stderr, /total\.currency/);
    assert.deepEqual(requests.map((request) => request.method), ["GET"]);
  });

  it("flags that pick different destinations exit 2 and send nothing", async () => {
    const { code, stderr } = await cli([...SEARCH, "--place", "plc_1"]);
    assert.equal(code, 2);
    assert.match(stderr, /^Error: --place-name and --place can't be given together/);
    assert.equal(requests.length, 0);
  });
});

describe("output", () => {
  it("prints each answer as the contract's compact text", async () => {
    for (const [args, name] of [
      [SEARCH, "search-shanghai-area"],
      [["hotels", "get", HOTEL], "hotel-long-description"],
      [OFFERS, "offers-two-hotels-one-unavailable"],
      [BOOK, "order-awaiting-payment"],
      [["orders", "get", ORDER], "order-confirmed"],
      [["orders", "list"], "list-orders"],
      [["orders", "cancel", ORDER, "--max-penalty", "120.00"], "cancel-order"],
    ] as const) {
      const { tool, data } = await fixture(name);
      reply = { status: 200, body: data };
      const { code, stdout, stderr } = await cli([...args]);
      assert.equal(code, 0, stderr);
      assert.equal(stdout, `${renderToolResult(tool, data, "cli")}\n`, name);
      assert.equal(stderr, "", name);
    }
  });

  it("an order with a payment link ends with the consent rule", async () => {
    const { data } = await fixture("order-awaiting-payment");
    reply = { status: 201, body: data };
    const { stdout } = await cli(BOOK);
    assert.match(stdout, /Only after they say yes, give them the payment link exactly as shown\.\n$/);
  });

  // An order holds no Alipay or WeChat Pay payment for the CLI to draw: the
  // answer is the order's text and nothing after it, on a TTY too.
  it("orders pay prints the paid order's text, and no code after it", async () => {
    const { data } = await fixture("order-confirmed");
    const read = { status: 200, body: (await fixture("order-payable-by-token")).data };
    const args = ["orders", "pay", ORDER, "--token", "spt_1TestToken0123456789", "--total", "365.00"];
    for (const preload of [[], [WIDE_TTY]]) {
      requests = [];
      replies = [read, { status: 200, body: data }];
      const { code, stdout, stderr } = await cli(args, {}, preload);
      assert.equal(code, 0, stderr);
      assert.deepEqual(requests[1]?.body, {
        sharedPaymentToken: "spt_1TestToken0123456789",
        total: { amount: "365.00", currency: "USD" },
      });
      assert.equal(stdout, `${renderToolResult("pay_order", data, "cli")}\n`);
      assert.ok(!stdout.includes("█"));
    }
  });

  it("orders pay --wallet and --method are no flags: each exits 2 and sends nothing", async () => {
    for (const flag of ["--wallet", "--method"]) {
      requests = [];
      const { code, stdout, stderr } = await cli(["orders", "pay", ORDER, flag, "--total", "365.00"]);
      assert.equal(code, 2, flag);
      assert.equal(stdout, "", flag);
      assert.match(stderr, new RegExp(flag));
      assert.equal(requests.length, 0, flag);
    }
    // --method was one in 5.x: the answer is what to do in 6.0, in one line.
    const { stderr } = await cli(["orders", "pay", ORDER, "--method", "stripe_alipay_wechat_pay", "--total", "365.00"]);
    assert.equal(stderr, "Error: --method is no flag of fortrip orders pay since 6.0: an order is paid here with --token and --total only; any other way, the user pays on the order's payment link\n");
  });

  // 6.0: the contact is one name.
  it("orders create takes the contact's name as --name: --first-name and --last-name are no flags", async () => {
    const { code, stderr } = await cli(BOOK);
    assert.equal(code, 0, stderr);
    assert.deepEqual((requests[0]?.body as { contact: unknown }).contact, {
      name: "John Smith",
      email: "john@example.com",
      phone: "+8613800000000",
    });
    for (const flag of ["--first-name", "--last-name"]) {
      requests = [];
      const refused = await cli([...BOOK, flag, "John"]);
      assert.equal(refused.code, 2, flag);
      assert.equal(refused.stderr, `Error: ${flag} is no flag of fortrip orders create since 6.0: give the contact's full name as --name\n`);
      assert.equal(requests.length, 0, flag);
    }
    const rooms = await cli(["hotels", "get", HOTEL, "--rooms"]);
    assert.equal(rooms.code, 2);
    assert.equal(rooms.stderr, "Error: --rooms is no flag of fortrip hotels get since 6.0: use --room-types\n");
  });

  it("--json prints the answer as one line of JSON, anywhere before --", async () => {
    const { data } = await fixture("order-awaiting-payment");
    reply = { status: 200, body: data };
    for (const args of [
      ["orders", "get", ORDER, "--json"],
      ["--json", "orders", "get", ORDER],
      ["orders", "--json", "get", ORDER],
    ]) {
      const { code, stdout } = await cli(args);
      assert.equal(code, 0, args.join(" "));
      assert.equal(stdout, `${JSON.stringify(data)}\n`, args.join(" "));
    }
    // After --, it is an argument: an order id that isn't one.
    const { code } = await cli(["orders", "get", "--", "--json"]);
    assert.equal(code, 2);
  });

  it("an answer the renderer doesn't know is shown as JSON, not an error", async () => {
    reply = { status: 200, body: { unexpected: true } };
    const { code, stdout } = await cli(["orders", "get", ORDER]);
    assert.equal(code, 0);
    assert.equal(stdout, `${renderToolResult("get_order", { unexpected: true }, "cli")}\n`);
  });
});

describe("errors", () => {
  it("an API error is the contract's rendering on stderr, with its exit code", async () => {
    for (const [name, exit] of [
      ["error-destination-ambiguous-suzhou", 1],
      ["error-search-too-broad-bali", 1],
      ["error-not-a-locality-patong", 1],
    ] as const) {
      const { status, envelope } = await errorFixture(name);
      reply = { status, body: envelope };
      const { code, stdout, stderr } = await cli(SEARCH);
      assert.equal(code, exit, name);
      assert.equal(stdout, "", name);
      assert.equal(stderr, `${renderError(envelope, undefined, "cli")}\n`, name);
    }
  });

  it("--json prints the error envelope as one line of JSON on stderr", async () => {
    const { status, envelope } = await errorFixture("error-destination-ambiguous-suzhou");
    reply = { status, body: envelope };
    const { code, stdout, stderr } = await cli([...SEARCH, "--json"]);
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr.split("\n").length, 2);
    const printed = JSON.parse(stderr);
    assert.deepEqual(printed, { ...(envelope as object), status });
  });

  it("invalid_request is exit 2, rate_limited exit 4", async () => {
    const error = (code: string, retryable = false) => ({
      error: { code, message: `${code} happened`, retryable, requestId: "req_1" },
    });
    reply = { status: 400, body: error("invalid_request") };
    assert.equal((await cli(SEARCH)).code, 2);
    reply = { status: 429, body: { error: { ...error("rate_limited", true).error, retryAfterSeconds: 7 } } };
    const limited = await cli(SEARCH);
    assert.equal(limited.code, 4);
    // The envelope here names no limit: the error is still worded from its code.
    assert.match(limited.stderr, /^Error rate_limited: too many calls of this kind in a short time\.\nRetryable: retry after 7 s\./);
  });

  // The service's message is complete, and the exit code is its own.
  it("client_outdated (HTTP 426) prints Fortrip's message as it is, exits 5, and nothing retries", async () => {
    const message =
      "This fortrip CLI (5.3.0) is too old for the service. Update it with `npm install -g fortrip@latest`, then run the command again.";
    const envelope = { error: { code: "client_outdated", message, retryable: false, requestId: "req_1" } };
    strictOutput(errorEnvelope).parse(envelope);
    assert.deepEqual(ERROR_CODES.client_outdated.status, [426]);
    reply = { status: 426, body: envelope };
    for (const args of [SEARCH, ["hotels", "get", HOTEL], OFFERS, BOOK, ["orders", "get", ORDER], ["orders", "list"], ["whoami"]]) {
      requests = [];
      const { code, stdout, stderr } = await cli(args);
      assert.equal(code, 5, args.join(" "));
      assert.equal(stdout, "", args.join(" "));
      assert.equal(stderr, `${message}\n`, args.join(" "));
      assert.equal(requests.length, 1, args.join(" "));
    }
    // orders cancel and orders pay read the order first: refused there, nothing is posted.
    for (const args of [
      ["orders", "cancel", ORDER, "--max-penalty", "12.50"],
      ["orders", "cancel", ORDER, "--close"],
      ["orders", "pay", ORDER, "--token", "spt_1TestToken0123456789", "--total", "125.00"],
    ]) {
      requests = [];
      const { code, stderr } = await cli(args);
      assert.equal(code, 5, args.join(" "));
      assert.equal(stderr, `${message}\n`, args.join(" "));
      assert.deepEqual(requests.map((r) => r.method), ["GET"], args.join(" "));
    }
    // With --json, the envelope, as for any error.
    const json = await cli([...SEARCH, "--json"]);
    assert.equal(json.code, 5);
    assert.deepEqual(JSON.parse(json.stderr), { ...envelope, status: 426 });
  });

  it("an unknown error code falls back to the HTTP status", async () => {
    reply = {
      status: 409,
      body: { error: { code: "brand_new", message: "Something new", retryable: true, requestId: "req_1" } },
    };
    const { code, stderr } = await cli(SEARCH);
    assert.equal(code, 1);
    assert.match(stderr, /^Error brand_new \(HTTP 409\): "Something new"\nRetryable\./);
  });

  it("a 401 for FORTRIP_TOKEN exits 3 with the server's error and tokenSource beside it", async () => {
    reply = {
      status: 401,
      body: { error: { code: "unauthenticated", message: "Invalid token", retryable: false, requestId: "req_1" } },
    };
    const { code, stdout, stderr } = await cli(["orders", "list"]);
    assert.equal(code, 3);
    assert.equal(stdout, "");
    // The contract words a known code itself; the server's message is not shown.
    assert.match(stderr, /^Error unauthenticated: the user is not signed in to Fortrip, or the sign-in is no longer accepted\.\n/);
    assert.doesNotMatch(stderr, /Invalid token/);
    assert.match(stderr, /^tokenSource: FORTRIP_TOKEN$/m);
    assert.match(stderr, /didn't accept FORTRIP_TOKEN/);

    const json = JSON.parse((await cli(["orders", "list", "--json"])).stderr);
    assert.equal(json.error.code, "unauthenticated");
    assert.equal(json.tokenSource, "FORTRIP_TOKEN");
  });

  it("the CLI's own error is text on stderr, or { error: { code, message, retryable, requestId, details } } with --json", async () => {
    const text = await cli(["hotels", "search", "--nope"]);
    assert.equal(text.code, 2);
    assert.match(text.stderr, /^Error: Unknown option '--nope'/);
    const json = await cli(["hotels", "search", "--nope", "--json"]);
    assert.equal(json.code, 2);
    const { error } = JSON.parse(json.stderr);
    assert.deepEqual(Object.keys(error), ["code", "message", "retryable", "requestId", "details"]);
    assert.match(error.requestId, /^local_[0-9a-f]{20}$/);
    assert.equal(error.code, "invalid_request");
    assert.match(error.message, /Unknown option '--nope'/);
    assert.equal(error.retryable, false);
    assert.deepEqual(error.details, { issues: [] });
    assert.equal(requests.length, 0);
  });

  it("with --json, the CLI's own errors are envelope-shaped, its facts beside the error", async () => {
    const usage = JSON.parse((await cli(["hotels", "nope", "--json"])).stderr);
    assert.match(usage.error.requestId, /^local_[0-9a-f]{20}$/);
    assert.deepEqual(usage, {
      error: {
        code: "invalid_request",
        message: 'Unknown command "hotels nope". Run `fortrip hotels --help`.',
        retryable: false,
        requestId: usage.error.requestId,
        details: { issues: [] },
      },
    });
    const unsendable = await cli(["whoami", "--json"], { FORTRIP_TOKEN: "a\nb" });
    assert.equal(unsendable.code, 3);
    const signIn = JSON.parse(unsendable.stderr);
    assert.equal(signIn.error.code, "unauthenticated");
    assert.equal(signIn.error.retryable, false);
    assert.equal(signIn.tokenSource, "FORTRIP_TOKEN");
    const down = JSON.parse((await cli(["orders", "list", "--json"], { FORTRIP_API_URL: "http://127.0.0.1:1" })).stderr);
    assert.equal(down.error.code, "service_unavailable");
    assert.equal(down.error.retryable, true);
    const badDir = JSON.parse(
      (await cli(["orders", "list", "--json"], { FORTRIP_TOKEN: "", XDG_CONFIG_HOME: "/dev/null/nope" })).stderr,
    );
    assert.equal(badDir.error.code, "cli_error");
    assert.equal(badDir.error.retryable, false);
    assert.equal(requests.length, 0);
  });

  it("every local --json error is the contract's envelope, closed for a code the contract knows", async () => {
    const runs = [
      await cli(["hotels", "search", "--nope", "--json"]),
      await cli(["hotels", "nope", "--json"]),
      await cli(["hotels", "offers", "--hotel", "1", ...STAY, "--room", "2", "--json"]),
      await cli(["whoami", "--json"], { FORTRIP_TOKEN: "a\nb" }),
      await cli(["orders", "list", "--json"], { FORTRIP_API_URL: "http://127.0.0.1:1" }),
      await cli(["orders", "list", "--json"], { FORTRIP_TOKEN: "", XDG_CONFIG_HOME: "/dev/null/nope" }),
    ];
    // Answers that aren't Fortrip's envelope.
    for (const status of [400, 401, 429, 502]) {
      reply = { status, body: { error: "not the envelope" }, headers: { "retry-after": "7" } };
      runs.push(await cli([...SEARCH, "--json"]));
    }
    for (const { stderr } of runs) {
      const { error } = JSON.parse(stderr);
      const schema = Object.hasOwn(ERROR_CODES, error.code) ? strictOutput(errorEnvelope) : errorEnvelope;
      const parsed = schema.safeParse({ error });
      assert.ok(parsed.success, `${stderr}${JSON.stringify(parsed.error?.issues)}`);
    }
  });

  it("a 429 that isn't Fortrip's envelope exits 4 as service_unavailable, retryable after Retry-After", async () => {
    reply = { status: 429, body: null, headers: { "retry-after": "7" } };
    const { code, stderr } = await cli([...SEARCH, "--json"]);
    assert.equal(code, 4);
    const { error } = JSON.parse(stderr);
    assert.equal(error.code, "service_unavailable");
    assert.equal(error.retryable, true);
    assert.equal(error.retryAfterSeconds, 7);
    assert.equal(error.details, undefined);
  });

  it("orders create --promotion-code sends the code; one that can't be used says why, and to order without it only if the user agrees, exit 1", async () => {
    const envelope = {
      error: {
        code: "promotion_code_unusable",
        message: "The promotion code can't be used.",
        retryable: false,
        requestId: "req_1",
        details: { reason: "below_min_spend" },
      },
    };
    strictOutput(errorEnvelope).parse(envelope);
    reply = { status: 422, body: envelope };
    const { code, stdout, stderr } = await cli([...BOOK, "--promotion-code", "FTR-3F2A9C1BKD"]);
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal((requests[0]?.body as { promotionCode?: string }).promotionCode, "FTR-3F2A9C1BKD");
    assert.equal(stderr, `${renderError(envelope, undefined, "cli", { tool: "create_order" })}\n`);
    assert.ok(
      stderr.includes("\nThe order is below this code's minimum spend.\nTell the user the code can't be used, and order without it only if they agree: run the command again without --promotion-code.\n"),
      stderr,
    );
    // Without the flag, no code is sent.
    requests = [];
    await cli(BOOK);
    assert.equal(Object.hasOwn(requests[0]?.body as object, "promotionCode"), false);
  });

  it("an unreachable API is retryable, said in the error", async () => {
    const { code, stderr } = await cli(["orders", "list"], { FORTRIP_API_URL: "http://127.0.0.1:1" });
    assert.equal(code, 1);
    assert.match(stderr, /^Error: Could not reach http:\/\/127\.0\.0\.1:1/);
    assert.match(stderr, /^retryable: true$/m);
    const json = await cli(["orders", "list", "--json"], { FORTRIP_API_URL: "http://127.0.0.1:1" });
    assert.equal(JSON.parse(json.stderr).error.retryable, true);
  });
});

describe("FORTRIP_TOKEN", () => {
  // The distinctive part of each value: it must not appear in any output.
  const SECRET = "SECRETPART";

  it("with a line break or other control character is refused before anything is sent, and never echoed", async () => {
    for (const bad of [
      `abc\n${SECRET}`,
      `abc\r\n${SECRET}`,
      `abc\u0007${SECRET}`,
      `abc\u007f${SECRET}`,
      `abc${SECRET}令牌`,
    ]) {
      const { code, stdout, stderr } = await cli(["whoami", "--json"], { FORTRIP_TOKEN: bad });
      assert.equal(code, 3, JSON.stringify(bad));
      const printed = JSON.parse(stderr);
      assert.match(printed.error.message, /FORTRIP_TOKEN/);
      assert.match(printed.error.message, /line break/);
      // The same answer as a token the server turns down: no link to open.
      assert.equal(printed.tokenSource, "FORTRIP_TOKEN");
      assert.equal(printed.loginUrl, undefined);
      assert.equal(printed.error.retryable, false);
      assert.ok(!stdout.includes(SECRET) && !stderr.includes(SECRET), JSON.stringify(bad));
    }
    assert.equal(requests.length, 0);
  });

  it("is still trimmed of surrounding whitespace", async () => {
    reply = { status: 200, body: { userId: "user_1", email: "a@b.c", name: "Ada" } };
    const { code } = await cli(["whoami"], { FORTRIP_TOKEN: `  ${TOKEN}\n` });
    assert.equal(code, 0);
    assert.equal(requests[0]?.authorization, `Bearer ${TOKEN}`);
  });
});

describe("whoami", () => {
  it("prints the account as text, or as JSON with --json", async () => {
    reply = { status: 200, body: { userId: "user_1", email: "a@b.c", name: null } };
    const text = await cli(["whoami"]);
    assert.equal(text.code, 0);
    assert.equal(requests[0]?.url, API.me);
    assert.equal(
      text.stdout,
      `Signed in to ${apiUrl}.\nuserId: user_1\nemail: a@b.c\nname: not given\n`,
    );
    const json = await cli(["whoami", "--json"]);
    assert.deepEqual(JSON.parse(json.stdout), { userId: "user_1", email: "a@b.c", name: null, apiUrl });
  });
});

/** Help is wrapped, so compare with whitespace collapsed. */
const flat = (text: string) => text.replace(/\s+/g, " ");

/** The arguments that run a command: `["hotels", "search"]`. */
const words = (spec: CommandSpec) => commandInvocation(spec).split(" ").slice(1);

describe("help", () => {
  it("--help lists the commands typed on their own and each group, with their summaries", async () => {
    for (const args of [["--help"], ["-h"], ["help"], []]) {
      const { code, stdout } = await cli(args);
      assert.equal(code, 0, args.join(" "));
      for (const spec of COMMANDS.filter((command) => command.group === null)) {
        assert.match(stdout, new RegExp(`^  ${spec.name}\\b`, "m"), spec.name);
        assert.ok(flat(stdout).includes(flat(spec.summary)), spec.name);
      }
      for (const group of COMMAND_GROUPS) {
        assert.match(stdout, new RegExp(`^  ${group.name} <command> `, "m"), group.name);
        assert.ok(flat(stdout).includes(flat(group.summary)), group.name);
      }
      // A group's commands are listed by the group's own help.
      for (const spec of COMMANDS.filter((command) => command.group !== null)) {
        assert.doesNotMatch(stdout, new RegExp(`^  ${spec.name}\\b`, "m"), spec.name);
      }
    }
  });

  it("<group> --help lists the group's commands, with their summaries", async () => {
    for (const group of COMMAND_GROUPS) {
      const specs = COMMANDS.filter((spec) => spec.group === group.name);
      for (const args of [["--help"], ["-h"], ["help"], []]) {
        const { code, stdout } = await cli([group.name, ...args]);
        assert.equal(code, 0, `${group.name} ${args.join(" ")}`);
        assert.match(stdout, new RegExp(`^Usage: fortrip ${group.name} <command> \\[options\\]$`, "m"));
        assert.match(stdout, new RegExp(`fortrip ${group.name} <command> --help`));
        assert.ok(flat(stdout).includes(flat(group.summary)), group.name);
        for (const spec of specs) {
          assert.match(stdout, new RegExp(`^  ${spec.name}\\b`, "m"), spec.name);
          assert.ok(flat(stdout).includes(flat(spec.summary)), spec.name);
        }
      }
    }
    assert.equal(requests.length, 0);
  });

  it("--help lists the global flags and points to per-command help", async () => {
    const { stdout } = await cli(["--help"]);
    assert.match(stdout, /fortrip <command> --help/);
    for (const option of GLOBAL_FLAGS) {
      const names = `${option.short ? `-${option.short}, ` : ""}--${option.flag}`;
      assert.ok(stdout.includes(names), names);
      assert.ok(flat(stdout).includes(flat(option.description)), option.flag);
    }
  });

  it("<command> --help prints that command's flags, placeholders and descriptions", async () => {
    for (const spec of COMMANDS) {
      const label = commandInvocation(spec);
      const { code, stdout } = await cli([...words(spec), "--help"]);
      assert.equal(code, 0, label);
      assert.match(stdout, new RegExp(`^Usage: ${label}\\b`), label);
      const text = flat(stdout);
      assert.ok(text.includes(flat(spec.summary)), label);
      for (const flag of [...spec.flags, ...(spec.options ?? [])]) {
        const name = `${"short" in flag && flag.short ? `-${flag.short}, ` : ""}--${flag.flag}${flag.placeholder ? ` ${flag.placeholder}` : ""}`;
        assert.ok(text.includes(name), `${label}: ${name}`);
        assert.ok(text.includes(flat(flag.description)), `${label} --${flag.flag}`);
      }
    }
  });

  it("-h works like --help, and anywhere in the command", async () => {
    for (const args of [
      ["orders", "create", "-h"],
      ["hotels", "offers", "--hotel", "1", "--help"],
      ["orders", "get", "-h"],
    ]) {
      const { code, stdout } = await cli(args);
      assert.equal(code, 0, args.join(" "));
      assert.match(stdout, new RegExp(`^Usage: fortrip ${args[0]} ${args[1]}\\b`));
    }
    assert.equal(requests.length, 0);
  });

  it("positionals are named in the usage", async () => {
    assert.match((await cli(["hotels", "get", "--help"])).stdout, /^Usage: fortrip hotels get <hotelId> /);
    assert.match((await cli(["orders", "get", "--help"])).stdout, /^Usage: fortrip orders get <orderId> /);
  });

  it("a command named like an object property is just unknown", async () => {
    for (const args of [["constructor", "--help"], ["hotels", "constructor", "--help"]]) {
      const { code, stderr } = await cli(args);
      assert.equal(code, 2, args.join(" "));
      assert.match(stderr, /^Error: Unknown command/);
    }
  });

  it("--help after -- is an argument, not a request for help", async () => {
    const { code } = await cli(["hotels", "get", "--", "--help"]);
    assert.equal(code, 2);
  });

  it("--help states the output, the base URL and FORTRIP_CURRENCY's commands", async () => {
    const typed = COMMANDS.filter((spec) => spec.flags.some((flag) => flag.field === "currency")).map(
      (spec) => commandInvocation(spec).replace(/^fortrip /, ""),
    );
    assert.deepEqual(typed, ["hotels search", "hotels offers"]);
    const { stdout } = await cli(["--help"]);
    assert.match(
      stdout,
      new RegExp(`^  FORTRIP_CURRENCY +Default --currency for ${typed.join(" and ")}$`, "m"),
    );
    assert.match(stdout, /^  FORTRIP_API_URL +API base URL \(default https:\/\/api\.fortrip\.ai\)$/m);
    assert.match(
      stdout,
      /^  FORTRIP_MCP_URL +MCP server URL for fortrip mcp \(default https:\/\/mcp\.fortrip\.ai\/\)$/m,
    );
    assert.match(flat(stdout), /Output is compact text on stdout; --json prints it as one line of JSON\./);
  });

  it("--help lists every exit code", async () => {
    const { stdout } = await cli(["--help"]);
    const codes = flat(stdout).match(/Exit codes: (.*?)\. Environment:/)?.[1] ?? "";
    assert.deepEqual(
      [...codes.matchAll(/(?:^|, )(\d) /g)].map((m) => Number(m[1])),
      Object.values(EXIT),
    );
    assert.match(codes, /5 this CLI is too old for Fortrip \(the error says how to update it\)$/);
  });

  it("no help names an API path", async () => {
    for (const args of [["--help"], ["hotels", "offers", "--help"], ["orders", "create", "--help"]]) {
      assert.doesNotMatch((await cli(args)).stdout, /\/api\/|\/v1\//);
    }
  });
});

describe("unknown commands", () => {
  it("a group's command typed without its group names the command", async () => {
    for (const [typed, meant] of [
      ["search", "`fortrip hotels search`"],
      ["create", "`fortrip orders create`"],
      ["get", "`fortrip hotels get` or `fortrip orders get`"],
      ["list", "`fortrip orders list`"],
    ]) {
      const { code, stdout, stderr } = await cli([typed as string, "x"]);
      assert.equal(code, 2, typed);
      assert.equal(stdout, "", typed);
      assert.equal(stderr, `Error: Unknown command "${typed}". Did you mean ${meant}?\n`);
    }
    assert.equal(requests.length, 0);
  });

  it("any other unknown command points at the help", async () => {
    for (const name of ["nope", "hotelz", "constructor", "toString"]) {
      const { code, stderr } = await cli([name]);
      assert.equal(code, 2, name);
      assert.equal(stderr, `Error: Unknown command "${name}". Run \`fortrip --help\`.\n`, name);
    }
  });

  it("an unknown command in a group is exit 2, pointing at the group's help", async () => {
    for (const [group, name] of [
      ["hotels", "nope"],
      ["hotels", "login"],
      ["orders", "refund"],
      // 6.0: an order is created with `orders create`.
      ["hotels", "book"],
    ]) {
      const { code, stderr } = await cli([group as string, name as string]);
      assert.equal(code, 2, `${group} ${name}`);
      assert.equal(stderr, `Error: Unknown command "${group} ${name}". Run \`fortrip ${group} --help\`.\n`);
    }
    assert.equal(requests.length, 0);
  });
});

describe("other commands", () => {
  it("mcp takes no arguments and exits 2", async () => {
    const { code, stderr } = await cli(["mcp", "extra"]);
    assert.equal(code, 2);
    assert.match(stderr, /mcp takes no arguments/);
  });

  it("--version and -v print the version", async () => {
    for (const flag of ["--version", "-v"]) {
      const { code, stdout } = await cli([flag]);
      assert.equal(code, 0);
      assert.match(stdout, /^\d+\.\d+\.\d+/);
    }
  });

  it("the user agent of every request is fortrip-cli/<the version --version prints>", async () => {
    const version = (await cli(["--version"])).stdout.trim();
    assert.equal(version, JSON.parse(await readFile("package.json", "utf8")).version);
    await cli(["orders", "list"]);
    await cli(SEARCH);
    assert.equal(requests.length, 2);
    for (const request of requests) assert.equal(request.userAgent, `fortrip-cli/${version}`);
  });
});
