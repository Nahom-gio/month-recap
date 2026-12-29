import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../login/worker.js';
import { startLogin, finishLogin } from '../app/login.js';
const page = 'https://me.example/app/', env = { PAGE_URL: page, CLIENT_ID: 'id', CLIENT_SECRET: 'top-secret' }, config = { clientId: 'id', exchange: 'https://login.example' };
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
const viaWorker = async (url, o, origin = 'https://me.example') => worker.fetch(new Request(url, { method: o.method, body: o.body, headers: { ...o.headers, Origin: origin } }), env);
// A pretend GitHub that checks the secret and PKCE as the real one does
const github = (t, challenge) => t.mock.method(globalThis, 'fetch', async (url, o) => {
  const b = JSON.parse(o.body); assert.equal(url, 'https://github.com/login/oauth/access_token');
  const good = b.client_secret === 'top-secret' && b.code === 'goodcode1234' && createHash('sha256').update(b.code_verifier).digest('base64url') === challenge() && b.redirect_uri === page;
  return Response.json(good ? { access_token: 'ghu_x', refresh_token: 'ghr_long' } : { error: 'bad_verification_code' });
});

test('the whole sign-in works, once, and never returns the secret or refresh token', async t => {
  const s = store(), url = new URL(await startLogin(config, { page, store: s, month: '2026-03' })), q = url.searchParams;
  assert.equal(url.origin, 'https://github.com'); assert.equal(q.get('code_challenge_method'), 'S256'); assert.equal(q.get('code_challenge').length, 43);
  github(t, () => q.get('code_challenge')); let raw;
  const back = { query: `?code=goodcode1234&state=${q.get('state')}`, page, store: s, fetcher: async (...a) => { const r = await viaWorker(...a); raw = await r.clone().text(); return r; } };
  assert.deepEqual(await finishLogin(config, back), { token: 'ghu_x', month: '2026-03' });
  assert.equal(raw, '{"token":"ghu_x"}');
  await assert.rejects(finishLogin(config, back), /expired or was not started/);
});
test('forged, late, cancelled and refused sign-ins stop', async t => {
  const begin = async () => { const s = store(); const u = new URL(await startLogin(config, { page, store: s, now: 1000 })); return [s, u.searchParams]; };
  const never = async () => assert.fail('must not call the service');
  let [s, q] = await begin(); await assert.rejects(finishLogin(config, { query: '?code=goodcode1234&state=forged', page, store: s, fetcher: never, now: 2000 }), /not started here/);
  [s, q] = await begin(); await assert.rejects(finishLogin(config, { query: `?code=goodcode1234&state=${q.get('state')}`, page, store: s, fetcher: never, now: 700000 }), /expired/);
  [s, q] = await begin(); await assert.rejects(finishLogin(config, { query: `?error=access_denied&state=${q.get('state')}`, page, store: s, fetcher: never, now: 2000 }), /cancelled/);
  [s, q] = await begin(); github(t, () => q.get('code_challenge')); await assert.rejects(finishLogin(config, { query: `?code=stolencode99&state=${q.get('state')}`, page, store: s, fetcher: viaWorker, now: 2000 }), /did not complete/);
  assert.equal(await finishLogin(config, { query: '', page, store: s }), null);
});
test('the function answers only the page, and only valid requests', async t => {
  const f = t.mock.method(globalThis, 'fetch', async () => assert.fail('must not reach GitHub'));
  const ok = { code: 'goodcode1234', verifier: 'a'.repeat(43), redirect: page }, post = (b, origin) => viaWorker('https://login.example/token', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }, origin);
  assert.equal((await post(ok, 'https://evil.example')).status, 403);
  for (const b of ['{', 'null', { ...ok, code: 'a b' }, { ...ok, verifier: 'short' }, { ...ok, redirect: 'https://evil.example/' }, 'x'.repeat(3000)]) assert.equal((await post(b)).status, 400);
  const pre = await viaWorker('https://login.example/token', { method: 'OPTIONS' }); assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), 'https://me.example');
  assert.equal((await viaWorker('https://login.example/', { method: 'POST', body: '{}' })).status, 404); assert.equal(f.mock.callCount(), 0);
});
