import { browserGet, collectGitHub, GitHubError } from './github.js';
import { startLogin, finishLogin } from './login.js';
import { login } from './config.js';
import { localDay } from '../summary.js';
const $ = id => document.getElementById(id), now = new Date();
$('gh-month').innerHTML = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return `<option value="${localDay(d).slice(0, 7)}">${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</option>`; }).join('');
const say = (text, bad) => { $('gh-status').textContent = text; $('gh-status').className = bad ? 'bad' : ''; };
let session = ''; // the signed-in token, in memory only
async function show() {
  const user = $('gh-user').value.trim().replace(/^@/, ''), token = session || $('gh-token').value.trim(), month = $('gh-month').value;
  if (!user) { say('Enter a GitHub username first.', true); $('gh-user').focus(); return; }
  $('gh-go').disabled = true; $('main').hidden = true; $('figs').innerHTML = '';
  $('title').textContent = 'Your git commits, month by month';
  try {
    const data = await collectGitHub({ get: browserGet(token), user, month, hasToken: !!token, progress: t => say(`${t}…`) });
    if (!data) say(`No commits found for ${user} in that month. ${token ? session ? 'Use "Choose private repositories" to pick what this page may read.' : 'Check that the token can read your repositories.' : 'Only public repositories are read without a token.'}`, true);
    else { history.replaceState(null, '', location.pathname); globalThis.showRecap({ months: [data] }); say(''); }
  } catch (err) {
    if (!(err instanceof GitHubError)) console.error(err);
    say(err instanceof GitHubError ? err.message : 'Something went wrong. Try again.', true);
  }
  $('gh-go').disabled = false;
}
$('gh-form').addEventListener('submit', e => { e.preventDefault(); show(); });
$('gh-go').disabled = false;

if (login.clientId && login.exchange) {
  const page = location.origin + location.pathname, store = sessionStorage;
  const query = location.search;
  if (query) history.replaceState(null, '', location.pathname); // the one-time code leaves the address bar at once
  $('gh-login').hidden = false; $('gh-private').hidden = true;
  $('gh-login').addEventListener('click', async () => { location.assign(await startLogin(login, { page, store, month: $('gh-month').value })); });
  try {
    const back = await finishLogin(login, { query, page, store });
    if (back) {
      say('Signing in…');
      const me = await browserGet(back.token)('/user');
      if (me.status !== 200) throw new GitHubError('GitHub did not accept the sign-in. Try again.');
      session = back.token; $('gh-user').value = me.body.login; if (back.month) $('gh-month').value = back.month;
      $('gh-login').hidden = true; $('gh-choose').hidden = false; $('gh-choose').href = `https://github.com/apps/${encodeURIComponent(login.appSlug)}/installations/new`;
      await show();
    }
  } catch (err) { say(err instanceof GitHubError ? err.message : 'The sign-in did not work. Try again.', true); }
}
