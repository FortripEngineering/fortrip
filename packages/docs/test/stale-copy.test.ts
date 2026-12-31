// Reads the output of `next build`, which the package's test script runs first.
// Each assertion pins one statement the old docs got wrong (spec §8.1).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { LIMITS, META_KEYS } from "@fortrip/agent-contract";

import { ERROR_ROWS } from "../lib/reference/error-docs.ts";
import { pageHtml, pageMarkdown, pageText } from "./built-page.ts";

const meaning = (code: string) => ERROR_ROWS.find((row) => row.code === code)?.meaning ?? "";

describe("stale statements stay fixed", () => {
  it("/api: no additive-only promise; /payments: the pay inputs and the order's token", () => {
    const text = pageText("/api");
    assert.doesNotMatch(text, /one of two ways/);
    assert.doesNotMatch(text, /changes only by adding/);
    assert.doesNotMatch(text, /payment or method/);
    // §8.1 item 3, the owner's ruling, which the changelog states in full.
    assert.match(text, /major version/);
    assert.match(text, /changelog/);
    assert.match(pageText("/changelog"), /[Uu]ntil general availability/);
    const payments = pageText("/payments");
    // The pay input is the token and the total: no other way is sent.
    assert.match(payments, /with sharedPaymentToken and total, the order's total\. A token pays one order only\./);
    assert.doesNotMatch(payments, /payment or method/);
    // An order offers a token as payment.tokenRequest; no list of methods.
    assert.ok(payments.includes("payment.tokenRequest"));
    assert.doesNotMatch(payments, /with method|payment\.methods/);
  });

  // Contract 6: a result is text only, on every tool.
  it("/mcp/results: a result is one text block, with no structured content or output schema", () => {
    const text = pageText("/mcp/results");
    assert.match(text, /A result is text only\. content holds exactly one block, of type text/);
    assert.match(text, /There is no structuredContent, and no tool declares an outputSchema/);
    assert.doesNotMatch(text, /content\[1\]|WeChat Pay code|image/);
    // An error is one text block too, its envelope in _meta: the Metadata table's row says so.
    assert.match(text, /A failed call has isError: true and one text block\./);
    assert.match(text, /ai\.fortrip\/error Every error The error envelope, as the HTTP API answers it\./);
    // Every _meta key the hosted server returns has its row.
    const html = pageHtml("/mcp/results");
    assert.deepEqual(Object.values(META_KEYS), ["ai.fortrip/requestId", "ai.fortrip/replayed", "ai.fortrip/error"]);
    for (const key of Object.values(META_KEYS)) {
      assert.ok(html.includes(`<td><code>${key}</code></td>`), key);
    }
    // Where a developer gets JSON instead.
    assert.match(text, /read it over the HTTP API, where each tool has an endpoint that answers JSON for the same input, or run the CLI command with --json/);
  });

  // The changelog says what each release changed in today's names: an agent
  // that reads it must not learn a tool, field or command that is gone.
  it("/changelog: names nothing a release removed, and lists no release before 6.0", () => {
    const changelog = readFileSync(new URL("../content/docs/changelog.mdx", import.meta.url), "utf8");
    assert.deepEqual(STALE.filter((pattern) => pattern.test(changelog)).map(String), []);
    assert.doesNotMatch(changelog, /^## [0-5]\./m);
    assert.match(changelog, /^## Before 6\.0$/m);
  });

  it("/mcp/results, /cli and /errors: what an offers call for several dates takes and answers, in both languages", () => {
    assert.match(pageText("/mcp/results"), /For several dates, the text goes hotel by hotel, with a line for each date\. Its totals are before any coupon and points/);
    assert.match(pageText("/zh/mcp/results"), /查多组日期时，文本按酒店分组，每组日期各占一行。这里的总价没有减优惠券和积分/);
    for (const [route, limit] of [
      ["/cli", `It takes up to ${LIMITS.offersStays} stays, hotels times dates:`],
      ["/zh/cli", `酒店数乘日期数最多 ${LIMITS.offersStays}：`],
    ] as const) {
      assert.ok(pageText(route).includes(limit), route);
      assert.ok(pageMarkdown(route).includes("fortrip hotels offers --hotel <hotelId> --room 2 \\\n  --dates 2027-05-11:2027-05-14 \\\n  --dates 2027-05-12:2027-05-15\n"), route);
    }
    assert.match(pageText("/errors"), /up to 15 per hotel for one date, or 3 per hotel on each of several, and 45 in all\./);
    assert.match(pageText("/zh/errors"), /查一组日期时每家酒店最多 15 个，查多组日期时每家酒店每组日期最多 3 个，总共最多 45 个。/);
  });

  it("/mcp/results: no nextStep field, the consent rule ends the text", () => {
    const text = pageText("/mcp/results");
    assert.doesNotMatch(text, /nextStep/);
    assert.match(text, /Every answer that holds a payment link has the consent rule\. Only the pay rule, which fortrip mcp alone adds, can come after it:/);
  });

  it("no page states the ways to pay or the pay inputs as a closed set by hand", () => {
    const docs = new URL("../content/docs/", import.meta.url).pathname;
    for (const page of readdirSync(docs, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".mdx"))) {
      const mdx = readFileSync(join(docs, page), "utf8");
      assert.doesNotMatch(mdx, /\b(?:one|two|three|four|five) ways\b/, page);
      assert.doesNotMatch(mdx, /`sharedPaymentToken`,? (?:or|and) `payment`|`payment`,? (?:or|and) `method`/, page);
      assert.doesNotMatch(mdx, /token,? or (?:by )?Alipay/, page);
    }
  });

  it("the quickstart points MCP clients at the hosted endpoint and client setup", () => {
    assert.match(pageHtml("/quickstart"), /href="\/install#clients"/);
    assert.match(pageHtml("/quickstart"), /href="\/install#remote-mcp"/);
  });

  it("an operation's MCP section says its result is one text block, and which clients are offered the tool", () => {
    for (const route of ["/reference/pay_order", "/reference/search_hotels"]) {
      const text = pageText(route);
      assert.match(text, /The result is one text block, content\[0\]: the answer as compact text/, route);
      assert.doesNotMatch(text, /content\[1\]/, route);
    }
    for (const tool of ["search_hotels", "get_hotel_offers"]) {
      assert.match(pageText(`/reference/${tool}`), /then the presentation hint when the answer shows at least one hotel and the note reminder when the call succeeds, even if it finds nothing\./);
      assert.match(pageText(`/zh/reference/${tool}`), /附上展示提示，在调用成功时（即使没有匹配结果）附上笔记提醒/);
    }
    assert.match(pageText("/reference/get_hotel"), /then the presentation hint when the answer shows at least one hotel\./);
    assert.match(pageText("/reference/search_hotels"), /search_hotels · Read-only\. It takes the input above as one object\. The result/);
    assert.match(pageText("/reference/pay_order"), /pay_order · Pays an order\. It takes the input above as one object\. It is offered through the CLI's fortrip mcp alone\./);
  });

  // Agents no longer open an Alipay or WeChat Pay payment: the user pays
  // that way on the payment link's page.
  it("the payments page names Alipay and WeChat Pay, in the payment link's way to pay", () => {
    assert.match(pageText("/payments"), /Alipay and WeChat Pay continue to the provider/);
  });

  it("the payment errors name the token and the payment page, never a method agents no longer have", () => {
    assert.match(meaning("payment_total_mismatch"), /same token/);
    assert.match(meaning("payment_total_mismatch"), /hasn't changed/);
    assert.match(meaning("payment_total_mismatch"), /charged nothing/);
    // payment_method_unavailable: the user pays by the payment link instead.
    assert.match(meaning("payment_method_unavailable"), /The user pays by `payment\.url`\./);
    for (const code of ["payment_total_mismatch", "payment_method_unavailable"]) {
      assert.doesNotMatch(meaning(code), /`method`|Alipay|WeChat|`payment\.methods`/, code);
    }
  });

  it("no page states the access token's lifetime or the order reference's length", () => {
    const docs = new URL("../content/docs/", import.meta.url).pathname;
    const lib = new URL("../lib/", import.meta.url).pathname;
    const examples = new URL("../examples/", import.meta.url).pathname;
    const files = [
      ...readdirSync(docs, { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".mdx") && f !== "changelog.mdx")
        .map((f) => join(docs, f)),
      ...readdirSync(lib, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => join(lib, f)),
      ...readdirSync(examples, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.(?:sh|py|ts)$/.test(f))
        .map((f) => join(examples, f)),
    ];
    assert.ok(files.length > 20, String(files.length));
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      assert.ok(!/\b24 hours?\b|\b24-hour\b|\ba day\b/i.test(source), `${file} states a token lifetime`);
      assert.ok(!/\bsix characters\b|\b6 characters\b/i.test(source), `${file} states a reference length`);
    }
    assert.match(pageText("/api"), /The access token is short-lived: its lifetime, in seconds, is the token response's expires_in\./);
    assert.match(pageText("/cli"), /An API key works until it is revoked; an access token is short-lived\./);
    assert.match(pageText("/payments"), /The order's reference starts with FT-\. The user quotes it to support\./);
  });

  it("no page types a CLI exit code", () => {
    const docs = new URL("../content/docs/", import.meta.url).pathname;
    for (const page of readdirSync(docs, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".mdx") && f !== "changelog.mdx")) {
      const prose = readFileSync(join(docs, page), "utf8").replace(/<Fact [^>]*\/>/g, "");
      assert.ok(!/\bexits? (?:with )?\[?(?:code )?\d/.test(prose), `${page} types an exit code`);
    }
  });

  it("/regions states no share its data can't show", () => {
    assert.doesNotMatch(pageText("/regions"), /\d\s?%/);
  });

  // The facts contracts 5 and 6 changed, as packages/contract/test/no-stale-copy.test.ts
  // keeps them out of what agents read. Pages say "in USD" of nothing: only
  // the token is USD-only, and no page needs the phrase for it.
  // The lib's text (error meanings, pay ways, limits, environment…) renders
  // into pages too.
  it("no page, fixture or lib text states an old fact, or says what is in USD", () => {
    const docs = new URL("../content/docs/", import.meta.url).pathname;
    const fixtures = new URL("../lib/reference/fixtures/", import.meta.url).pathname;
    const lib = new URL("../lib/", import.meta.url).pathname;
    const pages = readdirSync(docs, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".mdx") && f !== "changelog.mdx")
      .map((f) => ({ file: f, text: readFileSync(join(docs, f), "utf8") }));
    const fixtureTexts = readdirSync(fixtures)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ file: f, text: readFileSync(join(fixtures, f), "utf8") }));
    const libTexts = readdirSync(lib, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts"))
      .map((f) => ({ file: `lib/${f}`, text: readFileSync(join(lib, f), "utf8") }));
    assert.ok(
      pages.length > 10 && fixtureTexts.length > 5 && libTexts.length > 20,
      `${pages.length} ${fixtureTexts.length} ${libTexts.length}`,
    );
    for (const file of ["error-docs.ts", "pay-ways.ts", "limits.ts", "environment.ts"]) {
      assert.ok(libTexts.some((t) => t.file.endsWith(`/${file}`)), file);
    }
    const found = [...pages, ...fixtureTexts, ...libTexts].flatMap(({ file, text }) =>
      [...STALE, ...CNY_APART, /\bin USD\b/].filter((pattern) => pattern.test(text)).map((pattern) => `${file}: ${pattern}`),
    );
    assert.deepEqual(found, []);
  });
});

const STALE: readonly RegExp[] = [
  /payment is in USD/,
  /Charged in USD/,
  /in USD for offers/,
  /total in USD/,
  /the USD total/,
  // A request's money "must be USD, EUR, … or CNY" is the rule, and stays.
  /must be USD(?!, EUR)/,
  /displayCurrency/,
  /display-currency/,
  /\bapprox\b/,
  /--wallet/,
  /payment\.wallets/,
  /payment\.handlers/,
  /credentialLimits/,
  /cancel\.penalty\.amount/,
  /get_planning_guide/,
  /fortrip guide/,
  /US dollars/,
  /alipay_wechat_pay/,
  // Contract 6: one name and one place for each concept.
  /book_hotel/,
  /hotels book/,
  /payment\.methods/,
  /price\.total/,
  /chargeCurrency/,
  /cancel\.available/,
  /cancel\.reason/,
  /payment_total_changed/,
  /perNightAllRooms/,
  /hubTotal/,
  /hubIncludes/,
  /include=rooms/,
  /collectedAt/,
  /\basOf\b/,
  /--method/,
  /--first-name|--last-name/,
  /contact\.(?:firstName|lastName)/,
  /maxAmount/,
  /pricing\.scope/,
  /RateLimitScope/,
  /`param`/,
  /details_refused/,
  /WeChat Pay code|qrData/,
  // One offer is one order: no per-stay check, cap or removed order.
  /order_exists/,
  /order_removed/,
  /order_attempts_exhausted/,
  /ordersPerStay/,
  /[Oo]rders per stay/,
  /hasn't failed or expired/,
  /unless the offer's order failed/,
  // Contract 8: a price-match request on an offer whose price moved answers
  // offer_changed, as create_order does. price_changed was never released.
  /price_changed/,
];

/** Words that set CNY apart from the other currencies, and names that left
 *  with them. Pages only: the changelog names what 9.0 removed. */
const CNY_APART: readonly RegExp[] = [
  /mainland China/i,
  /no CNY price|refuses CNY/,
  /[Ee]xcept on a CNY order|除(?:人民币| CNY )订单/,
  /没有 CNY 价格|以外的币种经过换算/,
  /in yuan at their own rate|以人民币显示总价/,
  /currencyHint|currency_unsupported/,
];
