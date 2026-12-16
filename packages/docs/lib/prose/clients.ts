import { MCP_SERVER_URL, REPOSITORY_URL } from "@fortrip/agent-contract";

import marketplace from "../../../../.claude-plugin/marketplace.json" with { type: "json" };
import registry from "../../../../plugins/registry/server.json" with { type: "json" };

export const CLIENT_IDS = ["codex", "claude-code", "cursor", "claude-desktop", "claude-ai", "chatgpt"] as const;
export type ClientId = (typeof CLIENT_IDS)[number];

export interface ClientSetup {
  name: string;
  /** What to run, paste or type: `null` when there is nothing to copy. */
  code: { lang: "sh" | "json" | "text"; text: string } | null;
  steps: string[];
  note?: string;
}

/** `FortripEngineering/fortrip`, the repository the Claude Code marketplace is in. */
const repo = new URL(REPOSITORY_URL).pathname.slice(1);
const plugin = `${marketplace.plugins[0]?.name}@${marketplace.name}`;

export const CLIENT_SETUP: Record<ClientId, ClientSetup> = {
  codex: {
    name: "Codex",
    code: { lang: "sh", text: `codex mcp add fortrip --url ${MCP_SERVER_URL}\ncodex mcp login fortrip` },
    steps: [
      "Run the first command to add the server.",
      "Run the second and approve access in your browser.",
      "Start a new conversation and ask for a stay.",
    ],
  },
  "claude-code": {
    name: "Claude Code",
    code: { lang: "sh", text: `claude plugin marketplace add ${repo}#stable\nclaude plugin install ${plugin}` },
    steps: [
      "Run both commands. The plugin adds this server and Fortrip's skill.",
      "Start a new session, run `/mcp` and sign in to Fortrip in your browser.",
      "Ask for a stay.",
    ],
    note: `To add only the server, run \`claude mcp add --transport http fortrip ${MCP_SERVER_URL}\`.`,
  },
  cursor: {
    name: "Cursor",
    code: { lang: "json", text: JSON.stringify({ mcpServers: { fortrip: { url: MCP_SERVER_URL } } }, null, 2) },
    steps: [
      "Add this to `.cursor/mcp.json` in your project, or to `~/.cursor/mcp.json` for every project.",
      "Open Cursor's MCP settings and sign in to Fortrip in your browser when Cursor asks.",
      "Enable Fortrip's tools, then ask for a stay in Agent mode.",
    ],
  },
  "claude-desktop": claude("Claude Desktop"),
  "claude-ai": claude("claude.ai"),
  chatgpt: {
    name: "ChatGPT",
    code: null,
    steps: [
      "Add [Fortrip in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6afb18bddaf081919144985d701f7c6d).",
      "Sign in to Fortrip and enable it in the conversation.",
    ],
  },
};

function claude(name: string): ClientSetup {
  return {
    name,
    code: null,
    steps: [
      "Add [Fortrip from the Claude directory](https://claude.ai/directory/fortrip).",
      "Connect your Fortrip account in Claude and approve access in your browser.",
    ],
  };
}

export const CLIENT_SETUP_ZH: Record<ClientId, ClientSetup> = {
  codex: {
    ...CLIENT_SETUP.codex,
    steps: ["运行第一条命令添加远程服务器。", "运行第二条命令，在浏览器里授权。", "新建对话并尝试搜索酒店。"],
  },
  "claude-code": {
    ...CLIENT_SETUP["claude-code"],
    steps: ["运行两条命令。插件会同时添加远程 MCP 和 Skill。", "打开新会话，运行 `/mcp`，在浏览器里登录 Fortrip。"],
    note: `如果只需要服务器，改用 \`claude mcp add --transport http fortrip ${MCP_SERVER_URL}\`。`,
  },
  cursor: {
    ...CLIENT_SETUP.cursor,
    steps: [
      "将配置合并到项目的 `.cursor/mcp.json`，或全局配置 `~/.cursor/mcp.json`。",
      "在 MCP 设置里启用 Fortrip，按提示在浏览器里登录。",
      "在 Agent 模式下搜索酒店。",
    ],
  },
  "claude-desktop": claudeZh("Claude Desktop"),
  "claude-ai": claudeZh("claude.ai"),
  chatgpt: {
    ...CLIENT_SETUP.chatgpt,
    steps: ["添加 [ChatGPT 里的 Fortrip](https://chatgpt.com/plugins/plugin_asdk_app_6afb18bddaf081919144985d701f7c6d)。", "登录 Fortrip，在对话中启用插件。"],
  },
};

function claudeZh(name: string): ClientSetup {
  return {
    name,
    code: null,
    steps: ["在 [Claude 目录](https://claude.ai/directory/fortrip)添加 Fortrip。", "在 Claude 中连接 Fortrip 账号，按提示在浏览器里授权。"],
  };
}

/** The MCP Registry entry, by the name in `plugins/registry/server.json`. */
export const MCP_REGISTRY = {
  name: registry.name,
  url: `https://registry.modelcontextprotocol.io/v0.1/servers?search=${encodeURIComponent(registry.name)}&version=latest`,
  glamaUrl: `https://glama.ai/mcp/connectors/${registry.name}`,
};
