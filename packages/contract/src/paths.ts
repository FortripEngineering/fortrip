/** The public hosts of the v1 API and its MCP server. */
export const PUBLIC_ORIGINS = {
  api: "https://api.fortrip.ai",
  mcp: "https://mcp.fortrip.ai",
} as const;

/** The MCP server answers at the root of `PUBLIC_ORIGINS.mcp`. */
export const MCP_PATH = "/";

/** The URL to add as a remote MCP server. */
export const MCP_SERVER_URL = `${PUBLIC_ORIGINS.mcp}${MCP_PATH}`;

/** Installs the CLI skill into an agent, from `stable`: the commit the live
 *  docs were deployed from, which matches the live server, never `main`. */
export const SKILL_INSTALL_COMMAND =
  "npx skills add https://github.com/FortripEngineering/fortrip/tree/stable/skills/fortrip-cli";

export const REPOSITORY_URL = "https://github.com/FortripEngineering/fortrip";

export const DOCS_ORIGIN = "https://docs.fortrip.ai";
