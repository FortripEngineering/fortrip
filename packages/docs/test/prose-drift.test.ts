import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  LIMITS,
  ME_SCOPES,
  ORDER_HTTP,
  RATE_LIMITS,
} from "@fortrip/agent-contract";

import { ENVIRONMENT } from "../../cli/src/environment.ts";
import { PRE_RELEASE_POLICY } from "../lib/prose/compatibility.ts";
import { ENVIRONMENT_ROWS } from "../lib/reference/environment.ts";
import { pageHtml, pageMarkdown, pageText } from "./built-page.ts";

/*
 * The pages state some facts in prose. Each comes from the contract export
 * that owns it, through <Fact>; these fail when a page types a value itself.
 * (The values the server runs on are pinned by the contract's own tests.)
 */

const docs = new URL("../content/docs/", import.meta.url).pathname;
const source = (page: string) => readFileSync(join(docs, page), "utf8");

/** Every MDX page, by its path under content/docs. The changelog is left
 *  out: its entries state the values each release had, and rendering the
 *  current value through <Fact> would rewrite that history. */
const PAGES = readdirSync(docs, { recursive: true, encoding: "utf8" }).filter(
  (f) => f.endsWith(".mdx") && f !== "changelog.mdx",
);

/** What a reader sees as prose: code (fenced and inline), JSX tags and
 *  <Fact> tags removed. */
function prose(mdx: string): string {
  return mdx
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/<[^>]*>/g, " ");
}

/** The contract numbers prose may state, all from <Fact> or the export.
 *  Below 10 they are too common in plain English to tell apart. */
const NUMBERS = new Set(
  [
    ...Object.values(LIMITS),
    ...Object.values(ORDER_HTTP),
    ...Object.values(RATE_LIMITS).flatMap((r) => [r.limit, r.windowSeconds]),
  ].filter((v): v is number => typeof v === "number" && v >= 10),
);

/** The TypeScript files that hold prose, under lib/. */
const lib = new URL("../lib/", import.meta.url).pathname;
const PROSE_TS = [
  ...readdirSync(join(lib, "prose")).map((f) => `prose/${f}`),
  "reference/error-docs.ts",
  "reference/exit-codes.ts",
  // The copy of expanded components, generated pages' Markdown and llms.txt.
  "markdown/components.ts",
  "markdown/pages.ts",
  "markdown/widgets.ts",
  "llms.ts",
  "site.ts",
];

/** What a TypeScript file says: comments and interpolations removed, so a
 *  value interpolated from the contract never counts as typed. */
function tsProse(ts: string): string {
  return ts
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/\$\{[^}]*\}/g, " ");
}

/**
 * Typed numbers that state a fact no public export owns (reported to the
 * owner), or equal a contract value by coincidence. Each phrase must still
 * be in its file, so a stale entry fails too.
 */
const UNOWNED: Array<[file: string, phrase: string]> = [];

/** The contract numbers `text` (of `file`) types itself. */
function typedNumbers(file: string, text: string): string[] {
  let rest = text;
  for (const [owner, phrase] of UNOWNED) {
    if (owner !== file) continue;
    assert.ok(rest.includes(phrase), `${file}: "${phrase}" is gone; drop its UNOWNED entry`);
    rest = rest.replaceAll(phrase, " ");
  }
  const typed: string[] = [];
  for (const [match] of rest.matchAll(/(?<![\w.$-])\d{1,3}(?:,\d{3})+(?![\w.])|(?<![\w.-])\d+(?![\w.])/g)) {
    if (NUMBERS.has(Number(match.replaceAll(",", "")))) typed.push(`${file}: ${match}`);
  }
  return typed;
}

test("no page or prose module types a contract number itself", () => {
  assert.ok(PROSE_TS.length >= 4, PROSE_TS.join(", "));
  const typed = [
    ...PAGES.flatMap((page) => typedNumbers(page, prose(source(page)))),
    ...PROSE_TS.flatMap((file) => typedNumbers(file, tsProse(readFileSync(join(lib, file), "utf8")))),
  ];
  assert.deepEqual(typed, []);
});

test("the search pages state no threshold of the name rules: the service owns them", () => {
  for (const page of ["search.mdx", "search.zh.mdx"]) {
    const text = source(page);
    assert.ok(!text.includes("SEARCH_RULES"), page);
    assert.doesNotMatch(
      prose(text),
      /50,000|10,000|5,000|\b5 km\b|\b(?:100|50|20) times|up to 3 places|(?:100|50|20) 倍|最多 3 个地点/,
      page,
    );
  }
});

test("the API page states the replay header and the /me scopes from the contract; create_order's reference lists both statuses", () => {
  const page = source("api.mdx");
  assert.deepEqual(Object.keys(ORDER_HTTP), ["createdStatus", "replayedStatus", "replayedHeader"]);
  assert.ok(page.includes('<Fact path="ORDER_HTTP.replayedHeader" />'));
  for (const key of Object.keys(ME_SCOPES)) {
    assert.ok(page.includes(`<Fact path="ME_SCOPES.${key}" />`), key);
  }
  assert.doesNotMatch(prose(page), /\b20[01]\b|Idempotent-Replayed/);
  const text = pageText("/api");
  assert.ok(text.includes(`HTTP ${ORDER_HTTP.replayedStatus} with ${ORDER_HTTP.replayedHeader}: true`));
  const reference = pageMarkdown("/reference/create_order");
  assert.ok(reference.includes(`- \`${ORDER_HTTP.replayedStatus}\`: [Order](`) && reference.includes(`, with \`${ORDER_HTTP.replayedHeader}: true\`\n`));
  assert.ok(reference.includes(`- \`${ORDER_HTTP.createdStatus}\`: [Order](`));
  assert.ok(text.includes(`the ${ME_SCOPES.email} scope`));
});

test("no page says the payment page may charge a card in its local currency", () => {
  for (const page of PAGES) {
    assert.doesNotMatch(source(page), /local currency|Stripe's rate|Stripe 汇率|卡币种|GUIDE_SENTENCES/, page);
  }
});

test("the changelog owns the pre-release policy; the API page states it in one line and links there", () => {
  const plain = (policy: string) => policy.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("`", "");
  assert.match(plain(PRE_RELEASE_POLICY), /^Fortrip's agent API is pre-release\. Until general availability/);
  assert.ok(source("changelog.mdx").includes("<PreReleasePolicy />"));
  assert.ok(pageText("/changelog").includes(plain(PRE_RELEASE_POLICY)));
  // The changelog states it without a link to itself.
  assert.doesNotMatch(pageHtml("/changelog"), /href="\/changelog"[^>]*>changelog<\/a>/);
  assert.ok(!source("api.mdx").includes("<PreReleasePolicy"));
  assert.ok(pageText("/api").includes("Pre-release: breaking changes ship as a new major version; see the changelog."));
  assert.match(pageHtml("/api"), /href="\/changelog">changelog<\/a>/);
  for (const page of [...PAGES, "changelog.mdx"]) {
    assert.doesNotMatch(source(page), /Until general availability/, page);
  }
});

test("the CLI's environment table lists what a reader sets, and leaves out the variables only Fortrip's development uses", () => {
  const internal = ENVIRONMENT.filter((variable) => variable.internal).map((variable) => variable.name);
  assert.deepEqual(internal, ["FORTRIP_API_URL", "FORTRIP_MCP_URL"]);
  assert.deepEqual(
    ENVIRONMENT_ROWS.map((row) => row.name),
    ENVIRONMENT.filter((variable) => !variable.internal).map((variable) => variable.name),
  );
  assert.ok(source("cli/index.mdx").includes("<EnvironmentTable />"));
  const cli = pageText("/cli");
  for (const row of ENVIRONMENT_ROWS) assert.ok(cli.includes(row.name), row.name);
  for (const page of ["/cli", "/install"]) {
    for (const name of internal) assert.ok(!pageText(page).includes(name), `${page}: ${name}`);
    assert.doesNotMatch(pageText(page), /localhost|credentials\.json/, page);
  }
});

test("no page calls a remote agent environment a sandbox", () => {
  for (const page of PAGES) assert.doesNotMatch(source(page), /\bsandbox/i, page);
  assert.doesNotMatch(ENVIRONMENT_ROWS.map((row) => row.meaning).join(" "), /\bsandbox/i);
  assert.match(pageText("/cli"), /a remote agent environment or a CI run/);
});

test("the errors page: an unknown code exits by HTTP status; a wrong method is 405 with Allow", () => {
  const page = source("errors.mdx");
  assert.doesNotMatch(page, /including an error code the CLI doesn't know/);
  assert.ok(page.includes("<ExitCodes />"));
  assert.match(pageText("/errors"), /An error code the CLI doesn't know exits by its HTTP status: 400 → 2, 401 → 3, 429 → 4, any other status 1\./);
  assert.match(page, /`invalid_request` with HTTP 405 and an `Allow` header/);
});
