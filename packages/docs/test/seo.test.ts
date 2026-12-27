// Reads the output of `next build`, which the package's test script runs first.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  destination,
  CONTRACT_VERSION,
  CURRENCIES,
  DOCS_ORIGIN,
  FILTERABLE_AMENITIES,
  GLOBAL_FLAGS,
  cancelNextStep,
  LIMITS,
  MCP_SERVER_URL,
  ORDER_NEXT_STEP,
  ORDER_STATUSES,
  PAY_WAYS,
  PAYMENT_STATUSES,
  payNextStep,
  PRESENTATION_HINT,
  renderToolResult,
  TOOLS,
} from "@fortrip/agent-contract";

import { fact } from "../components/fact.tsx";
import { i18n, type Lang, localize, UI } from "../lib/i18n.ts";
import { OPERATIONS } from "../lib/openapi/build.ts";
import { MODEL_READS } from "../lib/markdown/pages.ts";
import { CLIENT_IDS, CLIENT_SETUP, MCP_REGISTRY } from "../lib/prose/clients.ts";
import { PRE_RELEASE_POLICY } from "../lib/prose/compatibility.ts";
import { MCP_TEXT_RULES, RULE_DOCS } from "../lib/prose/mcp-content.ts";
import { ORDER_STATUS_DOCS, PAYMENT_STATUS_DOCS } from "../lib/prose/order-statuses.ts";
import { PAY_WAY_DOCS } from "../lib/prose/pay-ways.ts";
import { ENDPOINTS } from "../lib/reference/api-docs.ts";
import { CLI_COMMANDS, RAW_BODY_EXAMPLE } from "../lib/reference/cli-commands.ts";
import { ERROR_ROWS } from "../lib/reference/error-docs.ts";
import { TOOL_INPUTS } from "../lib/reference/input-docs.ts";
import { limitRows, rateLimitRows } from "../lib/reference/limits.ts";
import { MCP_TOOLS } from "../lib/reference/mcp-tools.ts";
import { ENABLED_REGIONS } from "../lib/reference/regions.ts";
import { RESPONSE_DOCS, responseDoc } from "../lib/reference/response-docs.ts";
import { inputRows } from "../lib/reference/schema-rows.ts";
import { allPageRoutes, mdxRoute, pageHtml, pageMarkdown, pageRoutes, routeBody, withoutCode, withoutFences } from "./built-page.ts";

const routes = pageRoutes();
const absolute = (route: string) => new URL(route, DOCS_ORIGIN).href;
/** A URL without its trailing slash: Next writes the root as the bare origin. */
const bare = (url: string | undefined) => url?.replace(/\/$/, "");
const markdownUrl = (route: string) => `${DOCS_ORIGIN}${route === "/" ? "/index" : route}.md`;
const examples = new URL("../examples/", import.meta.url).pathname;
const docs = new URL("../content/docs/", import.meta.url).pathname;

/** An attribute's text, as React escapes it. */
const unescape = (text: string) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/** `assert.ok(text.includes(part))` for each part, naming the misses. */
function includesAll(text: string, parts: readonly string[], where: string) {
  assert.deepEqual(
    parts.filter((part) => !text.includes(part)),
    [],
    `${where} is missing these`,
  );
}

describe("llms.txt", () => {
  const text = routeBody("/llms.txt");

  it("opens with a title and a one-paragraph summary", () => {
    assert.match(text, /^# \S.*\n\n> \S[^\n]*\n/);
  });

  it("links every page's Markdown on the docs origin, and the OpenAPI document", () => {
    assert.ok(routes.length > 20, routes.join(", "));
    includesAll(text, [...routes.map((route) => `(${markdownUrl(route)})`), `(${DOCS_ORIGIN}/openapi.json)`], "llms.txt");
    // Nothing relative is left.
    assert.doesNotMatch(text, /\]\(\//);
  });

  it("says, as every page does, that a release candidate's version isn't released yet, and nothing once it is", () => {
    const says = (lang: Lang) => UI[lang].unreleased.replace("{version}", CONTRACT_VERSION.replace(/-rc\.\d+$/, ""));
    const rc = /-rc\.\d+$/.test(CONTRACT_VERSION);
    assert.equal(text.includes(says("en")), rc);
    for (const lang of i18n.languages) {
      for (const route of routes) {
        assert.equal(unescape(pageHtml(localize(lang, route))).includes(`>${says(lang)}<`), rc, `${lang} ${route}`);
        assert.equal(pageMarkdown(localize(lang, route)).includes(`\n\n${says(lang)}\n\n`), rc, `${lang} ${route}: Markdown`);
      }
    }
  });

  it("groups the pages like the sidebar", () => {
    const sections = ["(guide)", "(api)"].flatMap((tab) => {
      const meta = JSON.parse(readFileSync(new URL(`../content/docs/${tab}/meta.json`, import.meta.url), "utf8")) as {
        pages: string[];
      };
      return meta.pages.flatMap((entry) => /^---(.+)---$/.exec(entry)?.[1] ?? []);
    });
    assert.ok(sections.length > 1);
    includesAll(text, sections.map((name) => `\n## ${name}\n`), "llms.txt");
  });
});

describe("Markdown pages", () => {
  it("every page has one, titled, with no JSX left outside code", () => {
    const bad: string[] = [];
    for (const route of routes) {
      const markdown = pageMarkdown(route);
      if (!markdown.startsWith("# ")) bad.push(`${route}: no title`);
      const tag = /<[A-Z][^>]*>?/.exec(withoutCode(markdown));
      if (tag) bad.push(`${route}: ${tag[0]}`);
    }
    assert.deepEqual(bad, []);
  });

  it("an MDX page's Markdown has no MDX expression left outside code", () => {
    // Braces in an MDX page are expressions; the generated pages quote
    // contract text, which may hold braces as text.
    const mdx = readdirSync(docs, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".mdx"));
    assert.ok(mdx.length > 10);
    const bad: string[] = [];
    for (const file of mdx) {
      const route = mdxRoute(file);
      const brace = /.{0,40}[{}].{0,40}/.exec(withoutCode(pageMarkdown(route)));
      if (brace) bad.push(`${route}: ${brace[0]}`);
    }
    assert.deepEqual(bad, []);
  });

  it("llms-full.txt holds every page's Markdown in the order llms.txt lists them, and no JSX", () => {
    const full = routeBody("/llms-full.txt");
    const listed = [...routeBody("/llms.txt").matchAll(/\]\(([^)]+)\.md\)/g)].map((m) =>
      (m[1] as string).slice(DOCS_ORIGIN.length).replace(/^\/index$/, "/"),
    );
    assert.deepEqual(new Set(listed), new Set(routes));
    assert.equal(listed[0], "/");
    // /regions keeps its prose and links its Markdown for the list.
    const regionsList = `The list: [Regions you can search](${DOCS_ORIGIN}/regions.md).`;
    const pages = listed.map((route) => {
      const markdown = pageMarkdown(route);
      if (route !== "/regions") return markdown;
      const start = markdown.indexOf("regions in ");
      const at = markdown.lastIndexOf("\n\n", start) + 2;
      return `${markdown.slice(0, at)}${regionsList}\n`;
    });
    assert.equal(full, pages.join("\n\n"));
    assert.doesNotMatch(withoutCode(full), /<[A-Z]/);
  });

  it("leaves the region list out of llms-full.txt, and lists /regions in llms.txt by its URL only", () => {
    const full = routeBody("/llms-full.txt");
    const regions = pageMarkdown("/regions");
    for (const region of ENABLED_REGIONS.slice(0, 20)) {
      assert.ok(regions.includes(`\`${region.placeId}\``), region.placeId);
      assert.ok(!full.includes(region.placeId), region.placeId);
    }
    assert.ok(full.includes("# Regions you can search"));
    const line = routeBody("/llms.txt").split("\n").find((l) => l.includes(`(${DOCS_ORIGIN}/regions.md)`));
    assert.match(line ?? "", /^- \[Regions you can search\]\(https:\/\/[^)]+\/regions\.md\)$/);
  });

  it("replaces MDX heading markers with link targets and makes links absolute", () => {
    assert.ok(pageMarkdown("/zh/install").includes('<a id="clients"></a>'));
    assert.ok(pageMarkdown("/reference/get_hotel").includes('<a id="cli"></a>'));
    const bad: string[] = [];
    for (const route of routes) {
      const text = withoutCode(pageMarkdown(route));
      const anchor = /^#{1,6} .*\[#[^\]]*\][ \t]*$/m.exec(text);
      if (anchor) bad.push(`${route}: ${anchor[0]}`);
      const relative = /\]\((?!https?:\/\/|mailto:)[^)]*\)/.exec(text);
      if (relative) bad.push(`${route}: ${relative[0]}`);
    }
    assert.deepEqual(bad, []);
    // llms-full.txt is these pages joined, so it has neither either.
    assert.doesNotMatch(withoutCode(routeBody("/llms-full.txt")), /\[#[\w-]+\]$|\]\(\/|\]\(#/m);
  });

  it("every Markdown section link resolves in its language, including error table rows", () => {
    const pages = new Map(allPageRoutes().map((route) => [
      `${DOCS_ORIGIN}${route === "/" ? "/index" : route === "/zh" ? "/zh/index" : route}.md`,
      withoutFences(pageMarkdown(route)),
    ]));
    for (const [source, markdown] of pages) {
      for (const [, url, id] of markdown.matchAll(/\]\((https:\/\/[^# )]+\.md)#([\w.-]+)\)/g)) {
        if (!url?.startsWith(`${DOCS_ORIGIN}/`)) continue;
        assert.ok(pages.get(url)?.includes(`<a id="${id}"></a>`), `${source} → ${url}#${id}`);
      }
    }
  });

  it("links a page on the docs origin to its Markdown, keeping a #section", () => {
    assert.ok(pageMarkdown("/").includes(`](${DOCS_ORIGIN}/install.md#remote-mcp)`));
    assert.ok(pageMarkdown("/api").includes(`(${DOCS_ORIGIN}/changelog.md)`));
    // A link to a section of the same page names the page.
    assert.ok(pageMarkdown("/install").includes(`](${DOCS_ORIGIN}/install.md#local-mcp)`));
  });

  it("writes generated tables unpadded", () => {
    const padded: string[] = [];
    for (const route of routes) {
      for (const line of withoutFences(pageMarkdown(route)).split("\n")) {
        if (line.startsWith("|") && / {3}/.test(line)) padded.push(`${route}: ${line.slice(0, 60)}`);
      }
    }
    assert.deepEqual(padded, []);
  });

  it("/payments.md: facts resolved; the ways to pay and both status tables", () => {
    const markdown = pageMarkdown("/payments");
    assert.ok(!markdown.includes("<Fact"));
    assert.ok(markdown.includes(fact("ROUTES.get_hotel_offers")));
    for (const way of PAY_WAYS) {
      includesAll(markdown, [PAY_WAY_DOCS[way].title, PAY_WAY_DOCS[way].when, PAY_WAY_DOCS[way].charge], way);
    }
    includesAll(markdown, [...ORDER_STATUSES, ...PAYMENT_STATUSES].map((status) => `| \`${status}\``), "status tables");
    includesAll(markdown, ORDER_STATUSES.map((status) => ORDER_STATUS_DOCS[status]), "order statuses");
    includesAll(markdown, PAYMENT_STATUSES.map((status) => PAYMENT_STATUS_DOCS[status]), "payment statuses");
  });

  it("/api.md: every endpoint and the pre-release policy; /payments.md: the pay inputs", () => {
    const markdown = pageMarkdown("/api");
    includesAll(markdown, ENDPOINTS.map((e) => `\`${e.method} ${e.path}\``), "endpoint table");
    assert.ok(pageMarkdown("/payments").includes("with `sharedPaymentToken` and `total`, the order's `total`."), "pay inputs");
    assert.ok(markdown.includes(`[changelog](${DOCS_ORIGIN}/changelog.md)`));
    assert.ok(markdown.includes("Pre-release: breaking changes ship as a new major version"));
    assert.ok(pageMarkdown("/changelog").includes(PRE_RELEASE_POLICY.split(". ")[0]!));
  });

  it("/install.md: every client's setup and the remote server", () => {
    const markdown = pageMarkdown("/install");
    for (const id of CLIENT_IDS) {
      const client = CLIENT_SETUP[id];
      includesAll(markdown, [client.name, ...client.steps, ...(client.code ? [client.code.text] : [])], id);
    }
    includesAll(markdown, [`\`${MCP_SERVER_URL}\``, `\`${MCP_REGISTRY.name}\``], "remote server");
  });

  it("/mcp.md, /cli.md: the tool and command lists, the rules that end a result, flags and the raw body", () => {
    const mcp = pageMarkdown("/mcp");
    includesAll(mcp, MCP_TOOLS.map((tool) => `[\`${tool.name}\`](${DOCS_ORIGIN}/reference/${tool.name}.md#mcp)`), "tool list");
    // The rules that end a result's text, each on the line of the tools that carry it.
    for (const rule of Object.keys(RULE_DOCS) as Array<keyof typeof RULE_DOCS>) {
      const tools = MCP_TOOLS.filter((tool) => MCP_TEXT_RULES[tool.name].includes(rule)).map((tool) => tool.name);
      assert.ok(tools.length > 0, rule);
      const line = mcp.split("\n").find((l) => l.startsWith("- ") && l.includes(` end with ${RULE_DOCS[rule].name}`)) ?? "";
      includesAll(line, tools.map((tool) => `\`${tool}\``), rule);
    }
    // A search's rules say nothing of cancelling an eSIM: its order's text does.
    assert.doesNotMatch(RULE_DOCS.esimReadiness.says, /refund|cancel/i);
    const cli = pageMarkdown("/cli");
    includesAll(
      cli,
      CLI_COMMANDS.map((c) => `[\`${c.invocation}\`](${DOCS_ORIGIN}${c.tool ? `/reference/${c.tool}.md#cli` : `/cli/${c.slug}.md`})`),
      "command list",
    );
    includesAll(cli, GLOBAL_FLAGS.map((flag) => `--${flag.flag}`), "global flags");
    assert.ok(cli.includes(JSON.stringify(RAW_BODY_EXAMPLE)));
  });

  // MCP_TEXT_RULES says in which order the rules end a text: checked against
  // the contract's own renderer, on a page with an order to pay by link or
  // token and a paid order to cancel.
  it("the rules of a tool's result come in the order the contract writes them", () => {
    const payable = JSON.parse(readFileSync(new URL("../lib/reference/fixtures/order-awaiting-payment.json", import.meta.url), "utf8"));
    assert.ok(payable.payment.url && payable.payment.tokenRequest);
    const cancellable = {
      ...payable,
      status: "confirmed",
      payment: { ...payable.payment, status: "paid", url: null, expiresAt: null, tokenRequest: null },
      cancel: { blockedBy: null, penalty: { amount: "10.00", currency: "USD" }, refund: { amount: "122.40", currency: "USD" }, returnsCoupon: null },
    };
    const paragraphs: Record<string, string> = {
      cancel: cancelNextStep("mcp"),
      consent: ORDER_NEXT_STEP,
      pay: payNextStep("mcp"),
      presentation: PRESENTATION_HINT,
    };
    const rulesOf = (text: string) => text.split("\n\n").flatMap((block) => Object.keys(paragraphs).filter((rule) => paragraphs[rule] === block));
    // A page of orders gives no way to pay or cancel: no rule.
    const page = rulesOf(renderToolResult("list_orders", { data: [payable, cancellable], nextCursor: null }));
    assert.deepEqual(page, [...MCP_TEXT_RULES.list_orders]);
    assert.deepEqual(page, []);
    // A read that holds all three (here one that doesn't parse) has them in this order.
    const junk = { junk: 1, payment: { url: "https://fortrip.ai/pay/x", tokenRequest: { handler: {} } }, cancel: { blockedBy: null } };
    const order = rulesOf(renderToolResult("get_order", junk));
    assert.deepEqual(order, ["cancel", "consent", "pay"]);
    assert.deepEqual([...MCP_TEXT_RULES.get_order], order);
    // A new order has no cancel rule: the consent rule, then the pay rule.
    const created = renderToolResult("create_order", payable);
    assert.ok(created.endsWith(`\n\n${MCP_TEXT_RULES.create_order.map((rule) => paragraphs[rule]).join("\n\n")}`));
    // The answer of a cancellation or of a payment carries the rules of what it holds, as a read does.
    for (const tool of ["cancel_order", "pay_order"] as const) {
      assert.deepEqual([...MCP_TEXT_RULES[tool]], order, tool);
      const rulesOf = (data: unknown) =>
        renderToolResult(tool, data).split("\n\n").flatMap((block) => Object.keys(paragraphs).filter((rule) => paragraphs[rule] === block));
      assert.deepEqual(rulesOf(payable), ["consent", "pay"], tool);
      assert.deepEqual(rulesOf(cancellable), ["cancel"], tool);
    }
  });

  it("/errors.md: every error code, rate limit scope and limit", () => {
    const markdown = pageMarkdown("/errors");
    includesAll(markdown, ERROR_ROWS.map((row) => `| \`${row.code}\``), "error codes");
    includesAll(markdown, rateLimitRows().map((row) => `\`${row.scope}\``), "rate limits");
    includesAll(markdown, limitRows(LIMITS).map(([name]) => name), "limits");
  });

  it("/regions.md, /search.md: regions, destination kinds and amenities", () => {
    includesAll(pageMarkdown("/regions"), ENABLED_REGIONS.map((r) => `\`${r.placeId}\``), "regions");
    const search = pageMarkdown("/search");
    // Each kind with what it is for; every field is on the reference page.
    includesAll(search, destination.options.map((o) => `| \`${o.shape.kind.value}\` | ${o.shape.kind.description}`), "destination kinds");
    assert.ok(search.includes(`(${DOCS_ORIGIN}/reference/search_hotels.md#request-body)`), "destination fields");
    includesAll(search, FILTERABLE_AMENITIES.map((code) => `\`${code}\``), "amenities");
  });

  it("/schemas.md: every response object and its fields", () => {
    const markdown = pageMarkdown("/schemas");
    for (const doc of RESPONSE_DOCS) {
      if (doc.sameAs) {
        // One line pointing at the object it is, not its fields again.
        includesAll(markdown, [doc.title, `The answer is the [${responseDoc(doc.sameAs).title}](${DOCS_ORIGIN}/schemas.md#${doc.sameAs}).`], doc.id);
      } else if (doc.listOf) {
        includesAll(markdown, [doc.title, `\`data\` ([${responseDoc(doc.listOf).title}](${DOCS_ORIGIN}/schemas.md#${doc.listOf})[])`, "`nextCursor`"], doc.id);
      } else {
        includesAll(markdown, [doc.title, ...doc.rows.map((row) => `\`${row.path}\``)], doc.id);
      }
    }
  });

  it("the support address is a mailto link in a page's Markdown, once on /api.md", () => {
    const link = "[support@fortrip.ai](mailto:support@fortrip.ai)";
    assert.equal(pageMarkdown("/api").split(link).length - 1, 1);
    assert.ok(pageMarkdown("/faq").includes(link));
  });

  it("/examples.md: each example in fenced code, in every language", () => {
    const markdown = pageMarkdown("/examples");
    for (const [dir, ext] of [
      ["curl", "sh"],
      ["ts", "ts"],
      ["py", "py"],
    ] as const) {
      const name = "search";
      const code = readFileSync(join(examples, dir, `${name}.${ext}`), "utf8").trimEnd();
      assert.ok(markdown.includes(`\n${code}\n\`\`\``), `${dir}/${name}.${ext}`);
    }
  });

  it("/index.md: the ways to pay and the ways to connect; /api.md: the currencies", () => {
    const markdown = pageMarkdown("/");
    assert.ok(markdown.includes(`](${DOCS_ORIGIN}/payments.md#pay)`));
    assert.ok(markdown.includes(`](${DOCS_ORIGIN}/install.md#remote-mcp)`));
    includesAll(pageMarkdown("/api"), CURRENCIES.filter((c) => c !== "USD"), "currencies");
  });

  it("an operation's page has its input fields once, its tool and its command's usage; a command page its usage", () => {
    for (const tool of MCP_TOOLS) {
      const rows = inputRows(TOOL_INPUTS[tool.name]);
      const markdown = pageMarkdown(`/reference/${tool.name}`);
      includesAll(markdown, [`# ${tool.title}`, ...rows.map((r) => `\`${r.path}\``), `\`${tool.name}\` · ${tool.access}.`], tool.name);
      // The input is listed once, for the HTTP request, the tool and the command.
      assert.equal(markdown.split("\n## Input\n").length, 2, tool.name);
    }
    for (const command of CLI_COMMANDS) {
      const route = command.tool ? `/reference/${command.tool}` : `/cli/${command.slug}`;
      includesAll(pageMarkdown(route), [command.usage], command.slug);
      if (!command.tool) assert.ok(pageMarkdown(route).startsWith(`# ${command.title}`), command.slug);
    }
  });

  it("an API reference page has its method and path, its short description, the tool description under its label, and says where each field goes", () => {
    for (const op of OPERATIONS) {
      const markdown = pageMarkdown(`/reference/${op.id}`);
      assert.ok(markdown.includes(`\`${op.route.method} ${op.route.path}\``), op.id);
      assert.equal(markdown.split("\n")[2], `> ${op.summary}`, op.id);
      const tool = MCP_TOOLS.find((t) => t.name === op.endpoint.tool);
      if (tool) {
        // The description the model reads, verbatim, quoted under its label; it opens with the summary.
        assert.ok(markdown.includes(`**${MODEL_READS.en}**`), `${op.id}: no label`);
        assert.ok(markdown.replace(/^> ?/gm, "").includes(tool.summary), `${op.id}: no full description`);
        // Outside the quoted description, the summary is in the header only.
        const unquoted = markdown.split("\n").filter((line, i) => i === 2 || !line.startsWith(">")).join("\n");
        assert.equal(unquoted.split(op.summary).length, 2, `${op.id}: description repeated`);
      } else {
        assert.equal(markdown.split(op.summary).length, 2, `${op.id}: description repeated`);
        assert.ok(!markdown.includes(MODEL_READS.en), op.id);
        assert.doesNotMatch(markdown, /\/mcp\//, op.id);
      }
      assert.doesNotMatch(markdown, /\. the JSON body/, op.id);
    }
    assert.match(pageMarkdown("/reference/create_order"), /The JSON body holds every field\./);
    assert.match(pageMarkdown("/reference/pay_order"), /Path: `orderId`; the JSON body holds the rest\./);
  });
});

describe("sitemap and robots", () => {
  it("the sitemap lists every page, on the docs origin", () => {
    const xml = routeBody("/sitemap.xml");
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    // Every English page, and its Chinese page unless it is the changelog, which is in English alone.
    const translated = routes.filter((route) => route !== "/changelog").map((route) => localize("zh", route));
    assert.deepEqual(new Set(locs), new Set([...routes, ...translated].map(absolute)));
    includesAll(
      xml,
      [...MCP_TOOLS.map((t) => `/reference/${t.name}<`), ...CLI_COMMANDS.filter((c) => !c.tool).map((c) => `/cli/${c.slug}<`)],
      "sitemap",
    );
    assert.doesNotMatch(xml, /\/mcp\/|\/cli\/(?:hotels|orders)-/);
  });

  it("robots allows everything and points to the sitemap", () => {
    const robots = routeBody("/robots.txt");
    assert.match(robots, /^User-Agent: \*$/m);
    assert.match(robots, /^Allow: \/$/m);
    assert.ok(robots.includes(`Sitemap: ${DOCS_ORIGIN}/sitemap.xml`));
  });
});

describe("page metadata", () => {
  it("every page has a short description: at most 200 characters, in the meta and Open Graph tags", () => {
    const long: string[] = [];
    for (const route of routes) {
      const html = pageHtml(route);
      const meta = /<meta name="description" content="([^"]*)"/.exec(html)?.[1];
      const og = /<meta property="og:description" content="([^"]*)"/.exec(html)?.[1];
      if (!meta) long.push(`${route}: no description`);
      else if (unescape(meta).length > 200) long.push(`${route}: ${unescape(meta).length}`);
      if (og !== meta) long.push(`${route}: og:description differs`);
    }
    assert.deepEqual(long, []);
  });

  it("llms.txt summarises each page in at most 200 characters", () => {
    const lines = routeBody("/llms.txt").split("\n").filter((line) => /^\s*- \[/.test(line));
    assert.ok(lines.length >= routes.length);
    for (const line of lines) {
      const summary = /\]\([^)]+\)(?:: (.*))?$/.exec(line)?.[1] ?? "";
      assert.ok(summary.length <= 200, line.slice(0, 80));
    }
  });

  it("every page has a canonical URL on the docs origin and Open Graph tags", () => {
    const bad: string[] = [];
    for (const route of routes) {
      const html = pageHtml(route);
      const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
      if (bare(canonical) !== bare(absolute(route))) bad.push(`${route}: canonical ${canonical}`);
      for (const property of ["og:title", "og:type"]) {
        if (!html.includes(`property="${property}"`)) bad.push(`${route}: no ${property}`);
      }
      const ogUrl = /<meta property="og:url" content="([^"]+)"/.exec(html)?.[1];
      if (bare(ogUrl) !== bare(absolute(route))) bad.push(`${route}: og:url ${ogUrl}`);
    }
    assert.deepEqual(bad, []);
  });
});
