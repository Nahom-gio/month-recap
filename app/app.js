import { browserGet, collectGitHub, GitHubError } from './github.js';
import { localDay } from '../summary.js';
const $ = id => document.getElementById(id), now = new Date();
$('gh-month').innerHTML = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return `<option value="${localDay(d).slice(0, 7)}">${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</option>`; }).join('');
const say = (text, bad) => { $('gh-status').textContent = text; $('gh-status').className = bad ? 'bad' : ''; };
$('gh-go').disabled = false;
$('gh-form').addEventListener('submit', async e => {
  e.preventDefault();
  const user = $('gh-user').value.trim().replace(/^@/, ''), token = $('gh-token').value.trim(), month = $('gh-month').value;
  if (!user) { say('Enter a GitHub username first.', true); $('gh-user').focus(); return; }
  $('gh-go').disabled = true; $('main').hidden = true; $('figs').innerHTML = '';
  $('title').textContent = 'Your git commits, month by month';
  try {
    const data = await collectGitHub({ get: browserGet(token), user, month, hasToken: !!token, progress: t => say(`${t}…`) });
    if (!data) say(`No commits found for ${user} in that month. ${token ? 'Check that the token can read your repositories.' : 'Only public repositories are read without a token.'}`, true);
    else { history.replaceState(null, '', location.pathname); globalThis.showRecap({ months: [data] }); say(''); }
  } catch (err) {
    if (!(err instanceof GitHubError)) console.error(err);
    say(err instanceof GitHubError ? err.message : 'Something went wrong. Try again.', true);
  }
  $('gh-go').disabled = false;
});
