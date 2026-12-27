// Reads the output of `next build`, which the package's test script runs first.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  COMMANDS,
  commandInvocation,
  ERROR_CODES,
  GLOBAL_FLAGS,
  LIMITS,
  RATE_LIMITS,
  TOOLS,
} from "@fortrip/agent-contract";

import { fact } from "../components/fact.tsx";
import { limitRows } from "../lib/reference/limits.ts";
import { ENABLED_REGIONS } from "../lib/reference/regions.ts";
import { RESPONSE_DOCS } from "../lib/reference/response-docs.ts";
import { pageHtml, pageText } from "./built-page.ts";

const app = new URL("../.next/server/app/", import.meta.url).pathname;

/** A built page's HTML, React's `<!-- -->` text separators removed. */
const html = (route: string) => pageHtml(route).replaceAll("<!-- -->", "");

/** HTML-escaped as React writes text and attributes. */
const escaped = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");

// One page per operation, named as the contract names the tool. A command
// that calls an operation is on that page; any other is on the CLI page,
// under an anchor of its name.
const toolRoutes = TOOLS.map((tool) => ({ tool, route: `/reference/${tool.name}` }));
const commandRoutes = COMMANDS.map((spec) => ({
  spec,
  route: spec.tool ? `/reference/${spec.tool}` : "/cli",
  anchor: spec.tool ? "cli" : spec.group === null ? spec.name : `${spec.group}-${spec.name}`,
}));

describe("reference pages", () => {
  it("builds one page per contract tool, titled and described by the contract, and none under /mcp or /cli", () => {
    const built = readdirSync(join(app, "en", "reference")).filter((f) => f.endsWith(".html"));
    for (const { tool } of toolRoutes) assert.ok(built.includes(`${tool.name}.html`), tool.name);
    assert.deepEqual(readdirSync(join(app, "en", "mcp")).filter((f) => f.endsWith(".html")).sort(), ["results.html", "sign-in.html"]);
    assert.ok(!existsSync(join(app, "en", "cli")), "the CLI is one page");
    for (const { tool, route } of toolRoutes) {
      const page = html(route);
      assert.ok(page.includes(`<h1`) && page.includes(escaped(tool.title)), route);
      assert.ok(page.includes(tool.name), route);
    }
  });

  it("says on a tool's page where it is offered: pay_order through the bridge alone", () => {
    const alone = "It is offered through the CLI's fortrip mcp alone.";
    for (const { tool, route } of toolRoutes) {
      const text = pageText(route);
      assert.equal(text.includes(alone), tool.name === "pay_order", route);
    }
  });

  it("documents every contract command, with its invocation and every flag: on its operation's page, or on the CLI page", () => {
    for (const { spec, route, anchor } of commandRoutes) {
      const page = html(route);
      assert.ok(page.includes(`id="${anchor}"`), `${route}#${anchor}`);
      assert.ok(page.includes(escaped(commandInvocation(spec))), route);
      for (const flag of spec.flags) assert.ok(page.includes(`--${flag.flag}`), `${route} --${flag.flag}`);
    }
  });

  it("lists the MCP and CLI pages in the guide's sidebar, and every operation in the API reference's", () => {
    const guide = html("/quickstart");
    for (const route of ["/mcp", "/mcp/sign-in", "/mcp/results", "/cli"]) assert.ok(guide.includes(`href="${route}"`), route);
    const reference = html("/errors");
    for (const { route } of toolRoutes) assert.ok(reference.includes(`href="${route}"`), route);
  });

  it("lists every tool and command on the overviews", () => {
    const mcp = html("/mcp");
    for (const { tool, route } of toolRoutes) assert.ok(mcp.includes(`href="${route}#mcp"`), tool.name);
    const cli = html("/cli");
    for (const { route, anchor } of commandRoutes) assert.ok(cli.includes(`href="${route}#${anchor}"`), `${route}#${anchor}`);
    for (const option of GLOBAL_FLAGS) assert.ok(cli.includes(`--${option.flag}`), option.flag);
    assert.ok(cli.includes(`Needs Node.js ${fact("CLI_NODE_MAJOR")} or newer.`));
  });

  it("documents every response schema, error code, limit and rate limit", () => {
    const schemas = html("/schemas");
    for (const doc of RESPONSE_DOCS) assert.ok(schemas.includes(`id="${doc.id}"`), doc.id);
    const errors = html("/errors");
    for (const code of Object.keys(ERROR_CODES)) assert.ok(errors.includes(`id="code-${code}"`), code);
    for (const [label, value] of limitRows(LIMITS)) {
      assert.ok(errors.includes(escaped(label)) && errors.includes(escaped(value)), label);
    }
    for (const scope of Object.keys(RATE_LIMITS)) assert.ok(errors.includes(scope), scope);
  });

  it("lists every enabled region with its place id", () => {
    const regions = html("/regions");
    for (const region of ENABLED_REGIONS) assert.ok(regions.includes(region.placeId), region.placeId);
    assert.ok(regions.includes(`${ENABLED_REGIONS.length} regions`));
  });
});
