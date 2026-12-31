import { ACCOUNT_ROUTES, HTTP_ROUTES, PUBLIC_ORIGINS, routePath } from './contract.js';

const SESSION = 'fortrip.session';
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const REFRESH_BEFORE_MS = 60_000;
const TIMEOUT_MS = 30_000;

export class FortripError extends Error {
  constructor(code, { status = 0, details, retryAfter } = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.details = details ?? {};
    this.retryAfter = retryAfter;
  }
  /** Whether the request may have been carried out although it failed. */
  get outcomeUnknown() {
    return this.code === 'unreachable' || this.status >= 500;
  }
}

/** Fortrip's HTTP API as the signed-in user. The sign-in follows the CLI's
 *  (FortripEngineering/fortrip, packages/cli/src/auth.ts). */
export function createApi({ request, storage, clientId, now = Date.now }) {
  let config;
  let refreshing;
  // The sign-in under way: one left for another, or by signing out, counts no more.
  let attempt = 0;

  const session = () => JSON.parse(storage.getItem(SESSION) ?? 'null');

  async function send(url, options) {
    let response;
    let text;
    try {
      response = await request(url, { timeout: TIMEOUT_MS, ...options });
      text = await response.text();
    } catch {
      throw new FortripError('unreachable');
    }
    let body = null;
    try {
      // MCP answers as an event stream of one message.
      const data = /^(event|data|id):/.test(text) ? text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('') : text;
      body = JSON.parse(data);
    } catch {}
    return { ok: response.ok, status: response.status, body, retryAfter: Number(response.headers?.get('retry-after')) || undefined };
  }

  function unwrap({ ok, status, body, retryAfter }) {
    if (ok && body !== null) return body;
    throw new FortripError(body?.error?.code ?? 'internal', { status, details: body?.error?.details, retryAfter });
  }

  const get = (path, headers) => send(PUBLIC_ORIGINS.api + path, { headers });

  const postForm = (url, form) =>
    send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });

  const authConfig = async () => (config ??= unwrap(await get(ACCOUNT_ROUTES.authConfig.path)));

  function save({ ok, body }, refreshToken = '') {
    if (!ok || !body?.access_token) return false;
    storage.setItem(SESSION, JSON.stringify({
      accessToken: body.access_token,
      refreshToken: body.refresh_token || refreshToken,
      expiresAt: now() + (body.expires_in ?? 0) * 1000,
    }));
    return true;
  }

  async function refresh() {
    const { refreshToken } = session() ?? {};
    if (refreshToken) {
      const { tokenEndpoint } = await authConfig();
      const answer = await postForm(tokenEndpoint, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
      // The user signed out meanwhile, or someone else signed in: not for them.
      if (session()?.refreshToken !== refreshToken) throw new FortripError('unauthenticated', { status: 401 });
      if (save(answer, refreshToken)) return;
      // Only a refusal ends the session: a server in trouble may take the token later.
      if (!['invalid_grant', 'invalid_client'].includes(answer.body?.error))
        throw new FortripError('service_unavailable', { status: answer.status });
    }
    storage.removeItem(SESSION);
    throw new FortripError('unauthenticated', { status: 401 });
  }

  // One refresh at a time: the server may rotate the token.
  const refreshOnce = () => (refreshing ??= refresh().finally(() => (refreshing = undefined)));

  async function authorized(path, options = {}) {
    if (!session() || session().expiresAt - now() < REFRESH_BEFORE_MS) await refreshOnce();
    const once = () =>
      send(path.startsWith('https:') ? path : PUBLIC_ORIGINS.api + path, { ...options, headers: { ...options.headers, Authorization: `Bearer ${session().accessToken}` } });
    let answer = await once();
    if (answer.status === 401) {
      await refreshOnce();
      answer = await once();
    }
    return unwrap(answer);
  }

  return {
    signedIn: () => session() !== null,
    authorized,
    me: () => authorized(ACCOUNT_ROUTES.me.path),

    /** One of the contract's tools, by its name and input. */
    call(tool, input = {}) {
      const route = HTTP_ROUTES[tool];
      const path = routePath(route, input);
      if (route.method === 'GET') return authorized(path);
      const body = Object.fromEntries(Object.entries(input).filter(([key]) => !route.pathFields.includes(key)));
      return authorized(path, {
        method: route.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    },

    async startLogin() {
      const mine = ++attempt;
      const { deviceAuthorizationEndpoint, scopes } = await authConfig();
      const { ok, status, body } = await postForm(deviceAuthorizationEndpoint, { client_id: clientId, scope: scopes });
      if (!ok || !body?.device_code) throw new FortripError(body?.error ?? 'internal', { status });
      return {
        deviceCode: body.device_code,
        userCode: body.user_code,
        url: body.verification_uri.replace('https://', ''),
        interval: body.interval ?? 5,
        attempt: mine,
      };
    },

    /** `done`, `authorization_pending`, `slow_down`, or `left` for a sign-in
     *  that counts no more; anything else throws. */
    async pollLogin({ deviceCode, attempt: mine }) {
      const { tokenEndpoint } = await authConfig();
      const answer = await postForm(tokenEndpoint, { grant_type: DEVICE_CODE_GRANT, device_code: deviceCode, client_id: clientId });
      if (mine !== attempt) return 'left';
      if (save(answer)) return 'done';
      const error = answer.body?.error;
      if (error === 'authorization_pending' || error === 'slow_down') return error;
      throw new FortripError(error ?? 'internal', { status: answer.status });
    },

    /** Forgets the sign-in here even when the server can't be told. */
    async logout() {
      attempt++;
      const { refreshToken } = session() ?? {};
      storage.removeItem(SESSION);
      if (!refreshToken) return;
      const { revocationEndpoint } = await authConfig();
      await postForm(revocationEndpoint, { token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId });
    },
  };
}
