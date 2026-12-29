// GitHub App sign-in with state and PKCE. The token stays in memory and is gone when the tab reloads.
import { GitHubError } from './github.js';
const KEY = 'month-recap-login';
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export async function startLogin(config, { page, store, month, now = Date.now() }) {
  const state = random(), verifier = random();
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  store.setItem(KEY, JSON.stringify({ state, verifier, month, at: now }));
  return `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: config.clientId, redirect_uri: page, state, code_challenge: challenge, code_challenge_method: 'S256' })}`;
}

// Returns null when this is not a return from GitHub, else { token, month }
export async function finishLogin(config, { query, page, store, fetcher = (...a) => fetch(...a), now = Date.now() }) {
  const q = new URLSearchParams(query);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return null;
  let saved = null;
  try { saved = JSON.parse(store.getItem(KEY)); } catch { /* treated as missing */ }
  store.removeItem(KEY); // single use
  if (!saved || saved.state !== q.get('state') || now - saved.at > 600000) throw new GitHubError('The sign-in expired or was not started here. Try again.');
  if (q.has('error')) throw new GitHubError(q.get('error') === 'access_denied' ? 'You cancelled the GitHub sign-in.' : 'GitHub refused the sign-in. Try again.');
  let r;
  try { r = await fetcher(`${config.exchange}/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: q.get('code'), verifier: saved.verifier, redirect: page }), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new GitHubError('The sign-in service could not be reached. Try again in a moment.'); }
  const body = await r.json().catch(() => ({}));
  if (r.status !== 200 || typeof body.token !== 'string') throw new GitHubError('GitHub did not complete the sign-in. Try again.');
  return { token: body.token, month: saved.month };
}
