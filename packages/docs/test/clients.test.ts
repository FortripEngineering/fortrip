// Reads the output of `next build`, which the package's test script runs first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { MCP_SERVER_URL } from "@fortrip/agent-contract";

import { fact } from "../components/fact.tsx";
import { CLIENT_IDS, CLIENT_SETUP } from "../lib/prose/clients.ts";
import { pageHtml, pageMarkdown, pageText, routeBody } from "./built-page.ts";

describe("client setup", () => {
  it("covers each client once, in order", () => {
    assert.deepEqual(Object.keys(CLIENT_SETUP), [...CLIENT_IDS]);
    assert.deepEqual(CLIENT_IDS, ["codex", "claude-code", "cursor", "claude-desktop", "claude-ai", "chatgpt"]);
  });

  it("uses directory listings before custom setup in both languages", () => {
    for (const prefix of ["", "/zh"]) {
      for (const page of ["/quickstart", "/install"]) {
        const html = pageHtml(prefix + page);
        assert.ok(html.includes("https://claude.ai/directory/fortrip"));
        assert.ok(html.includes("https://chatgpt.com/plugins/plugin_asdk_app_6afb18bddaf081919144985d701f7c6d"));
        assert.doesNotMatch(html, /developer mode|开发者模式/i);
        const markdown = pageMarkdown(prefix + page);
        assert.ok(markdown.includes(MCP_SERVER_URL));
        assert.ok(markdown.indexOf("MCP") < markdown.indexOf("CLI"));
      }
      assert.doesNotMatch(pageMarkdown(prefix + "/quickstart"), /npx |npm install/);
      assert.match(pageMarkdown(prefix + "/install"), /hotels search --place-name Kyoto --country JP --limit 3/);
    }
    for (const id of ["codex", "claude-code", "cursor"] as const) {
      assert.ok(JSON.stringify(CLIENT_SETUP[id]).includes(MCP_SERVER_URL), id);
    }
  });

  it("keeps the CLI skill, terminal commands and local MCP bridge on the live tag", () => {
    const pkg = fact("CLI_PACKAGE");
    assert.equal(pkg, "fortrip@live");
    const skill = readFileSync(new URL("../../../skills/fortrip-cli/SKILL.md", import.meta.url), "utf8");
    assert.ok(skill.includes(`npx -y ${pkg} <command>`));
    assert.match(skill, /whoami --json[\s\S]*standard[\s\S]*merchant/);
    for (const prefix of ["", "/zh"]) {
      const install = pageMarkdown(prefix + "/install");
      for (const command of ["login", "whoami --json", "hotels search --place-name Kyoto --country JP --limit 3"]) {
        assert.ok(install.includes(`npx -y ${pkg} ${command}`), command);
      }
      assert.ok(install.replace(/\s+/g, "").includes(`"args":["-y","${pkg}","mcp"]`));
      assert.ok(pageText(prefix + "/install").includes(`npx -y ${pkg} login`));
      assert.ok(pageText(prefix + "/cli").includes(`npm install -g ${pkg}`));
      assert.ok(pageMarkdown(prefix + "/cli").includes(`npm install -g ${pkg}`));
      assert.doesNotMatch(install + skill + pageMarkdown(prefix + "/cli"), /npx (?:-y )?fortrip |fortrip@(?:latest|next|\d)/);
    }
    const full = routeBody("/llms-full.txt");
    assert.ok(full.includes(`npx -y ${pkg} login`));
    assert.ok(full.includes(`npm install -g ${pkg}`));
    assert.doesNotMatch(full, /fortrip@(?:latest|next|\d)/);
  });

  it("explains recovery in Chinese alongside the CLI, HTTP and MCP steps", () => {
    assert.match(pageMarkdown("/zh/errors"), /本地 MCP 桥接/);
    for (const page of ["/zh/api", "/zh/mcp"]) {
      assert.match(pageMarkdown(page), /先用 .get_order. 查单/);
      assert.doesNotMatch(pageMarkdown(page), /after a timeout, read the order/i);
    }
  });

  it("/install shows every client and the MCP Registry entry", () => {
    const text = pageText("/install");
    for (const id of CLIENT_IDS) assert.ok(text.includes(CLIENT_SETUP[id].name), id);
    assert.ok(text.includes(MCP_SERVER_URL));
    assert.match(text, /MCP Registry/);
    assert.doesNotMatch(text, /coming soon/i);
  });
});
