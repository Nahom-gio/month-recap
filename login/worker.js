// The only server part: swaps GitHub's one-time code for a token, because that step needs the client secret.
// It stores nothing and logs nothing. Commits never pass through it.
const reply = (status, body, origin) => new Response(body && JSON.stringify(body), { status, headers: {
  'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
  ...(origin && { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }) } });

export default {
  async fetch(request, env) {
    const allowed = new URL(env.PAGE_URL).origin;
    if (request.headers.get('Origin') !== allowed) return reply(403, { error: 'forbidden' });
    if (new URL(request.url).pathname !== '/token') return reply(404, { error: 'not_found' }, allowed);
    if (request.method === 'OPTIONS') return reply(204, null, allowed);
    if (request.method !== 'POST') return reply(405, { error: 'method' }, allowed);
    let input;
    try { const text = await request.text(); input = text.length < 2000 ? JSON.parse(text) : null; } catch { input = null; }
    const { code, verifier, redirect } = input || {};
    if (typeof code !== 'string' || !/^[\w-]{10,200}$/.test(code) || typeof verifier !== 'string' || !/^[\w-]{43}$/.test(verifier) || redirect !== env.PAGE_URL) return reply(400, { error: 'invalid' }, allowed);
    try {
      const r = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'month-recap' },
        body: JSON.stringify({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, code, code_verifier: verifier, redirect_uri: env.PAGE_URL }) });
      const body = await r.json();
      // Only the 8-hour token goes back. The 6-month refresh token is dropped.
      return body.access_token ? reply(200, { token: body.access_token }, allowed) : reply(401, { error: 'refused' }, allowed);
    } catch { return reply(502, { error: 'github' }, allowed); }
  },
};
