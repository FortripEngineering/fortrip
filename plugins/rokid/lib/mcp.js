import { META_KEYS, PUBLIC_ORIGINS } from './contract.js';

const PROTOCOL = '2025-06-18';
const TOOLS = 'fortrip.tools';
// Longer than the slowest tool, so an order is not given up on while it is made.
const TIMEOUT_MS = 150_000;

/** Fortrip's MCP server, as the signed-in user. */
export function createMcp({ api, storage }) {
  let id = 0;
  let opening;

  async function rpc(method, params) {
    const { result, error } = await api.authorized(`${PUBLIC_ORIGINS.mcp}/`, {
      method: 'POST',
      timeout: TIMEOUT_MS,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': PROTOCOL },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    if (error) throw Object.assign(new Error(error.message), { code: 'mcp_error' });
    return result;
  }

  async function read() {
    const { instructions = '' } = await rpc('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'fortrip-rokid', version: '1.0.0' } });
    const tools = [];
    let cursor;
    do {
      const page = await rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    const opened = { instructions, tools };
    try {
      storage.setItem(TOOLS, JSON.stringify(opened));
    } catch {}
    return opened;
  }

  return {
    /** The server's tools. Those of last time answer at once, and are read
     *  again for the next start: a new tool needs no new version of the app. */
    async open() {
      let kept = null;
      try {
        kept = JSON.parse(storage.getItem(TOOLS));
      } catch {}
      opening ??= read().catch((error) => {
        opening = undefined;
        throw error;
      });
      if (!kept) return opening;
      opening.catch(() => {});
      return kept;
    },

    /** The tool's text. `isError`: it was refused or failed, and the text says
     *  why; `error` is the API's own error, with its code. */
    async call(name, input) {
      const { content, isError, _meta } = await rpc('tools/call', { name, arguments: input });
      return { isError: Boolean(isError), error: _meta?.[META_KEYS.error]?.error, text: content.map(({ text }) => text ?? '').join('\n') };
    },
  };
}
