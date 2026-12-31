// A stand-in for Fortrip: its MCP server with `texts` for answers, and what
// the app reads of its HTTP API. The tests run on it, and so does the demo.
export function createServer({ tools, texts, orders }) {
  const calls = [];
  const answers = {
    ...Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, () => text])),
    get_order_json: (path) => orders.find(({ orderId, items }) => path.includes(orderId) || items.some(({ itemId }) => path.includes(itemId))),
    me: () => ({ userId: 'user_1', email: 'kenji@example.com', name: 'Kenji Sato', tier: 'standard', merchant: null }),
    auth_config: () => ({
      issuer: 'https://clerk.test', clientId: 'cli', scopes: 'openid offline_access', deviceAuthorizationEndpoint: 'https://auth.test/device',
      tokenEndpoint: 'https://auth.test/token', revocationEndpoint: 'https://auth.test/revoke',
    }),
    device: () => ({ device_code: 'dc', user_code: 'ABCD-EFGH', verification_uri: 'https://fortrip.ai/device', expires_in: 600, interval: 5 }),
    token: () => ({ access_token: 'at', refresh_token: 'rt', expires_in: 86_400 }),
    revoke: () => ({}),
  };
  const PATHS = { '/v1/me': 'me', '/v1/auth/config': 'auth_config', '/device': 'device', '/token': 'token', '/revoke': 'revoke' };

  const respond = (body, status = 200, text = JSON.stringify(body)) => ({ ok: status < 400, status, headers: { get: () => null }, text: async () => text });

  async function mcp({ id, method, params }) {
    if (method === 'initialize') return { id, result: { instructions: 'Fortrip books hotels.' } };
    if (method === 'tools/list') return { id, result: { tools } };
    calls.push({ name: params.name, input: params.arguments });
    const answer = refused(tools.find(({ name }) => name === params.name)?.inputSchema, params.arguments) ?? await answers[params.name](params.arguments);
    return { id, result: { content: [{ type: 'text', text: answer.error ?? answer }], isError: Boolean(answer.error), ...(answer.code && { _meta: { 'ai.fortrip/error': { error: { code: answer.code, message: '', details: {}, retryAfterSeconds: answer.wait } } } }) } };
  }

  /** An answer is a body, or `{ status, body }` for a failure; a throw is a lost connection. */
  async function request(url, { headers = {}, body } = {}) {
    if (url.startsWith('https://mcp.')) {
      const answer = await mcp(JSON.parse(body));
      return respond(null, 200, `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', ...answer })}\n\n`);
    }
    const [, path] = /^https:\/\/[^/]+([^?]*)/.exec(url);
    const name = PATHS[path] ?? 'get_order_json';
    calls.push({ name, headers, input: Object.fromEntries(new URLSearchParams(body ?? '')) });
    const answer = await answers[name](path);
    return answer.status >= 400 ? respond(answer.body, answer.status) : respond(answer);
  }

  return { request, answers, calls };
}

/** What the server says of a call with a field it doesn't know, or null. */
function refused(schema, value, path = '') {
  if (Array.isArray(value)) return value.map((one, i) => refused(schema?.items, one, `${path}/${i}`)).find(Boolean) ?? null;
  if (!schema?.properties || !value || typeof value !== 'object') return null;
  for (const [key, one] of Object.entries(value)) {
    if (!(key in schema.properties) && schema.additionalProperties === false) return { error: `Error invalid_request: the request can't be accepted as sent, and nothing was done.\n- Field ${path}/${key}: "Unknown field"` };
    const inner = refused(schema.properties[key], one, `${path}/${key}`);
    if (inner) return inner;
  }
  return null;
}
