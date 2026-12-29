// Collects one month of a person's commits from the GitHub API. `get(path)` returns { status, body, left, reset }.
import { describe, summarise, lastDay, localDay } from '../summary.js';

export class GitHubError extends Error {}
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return localDay(new Date(y, m - 1, d + n)); };

export function browserGet(token, fetcher = (...a) => fetch(...a)) {
  return async path => {
    let r;
    try {
      r = await fetcher(`https://api.github.com${path}`, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }) }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    } catch { throw new GitHubError('GitHub could not be reached. Check your connection and try again.'); }
    const left = r.headers.get('x-ratelimit-remaining');
    return { status: r.status, body: await r.json().catch(() => ({})), left: left === null ? Infinity : +left, reset: +r.headers.get('x-ratelimit-reset') };
  };
}

const check = (r, hasToken) => {
  if (r.status === 200) return r.body;
  if (r.status === 401) throw new GitHubError('GitHub did not accept the token. Check that it is complete and has not expired.');
  if (r.status === 429 || (r.status === 403 && (r.left === 0 || /rate limit/i.test(r.body.message || '')))) {
    const min = r.reset ? Math.max(1, Math.ceil((r.reset * 1000 - Date.now()) / 60000)) : 1;
    throw new GitHubError(`GitHub's limit is reached. Try again in ${min} minute${min === 1 ? '' : 's'}${hasToken ? '' : ', or add a token for a higher limit'}.`);
  }
  if (r.status === 422) throw new GitHubError('GitHub does not know this username, or its commits are hidden.');
  throw new GitHubError(`GitHub answered with an error (${r.status}). Try again in a moment.`);
};

export async function collectGitHub({ get, user, month, hasToken = false, today = localDay(), progress = () => {} }) {
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(user)) throw new GitHubError('That is not a GitHub username.');
  const first = `${month}-01`, last = lastDay(month), repos = new Map(), shas = new Set(), work = new Map(), notes = [];
  const mine = c => c.author?.login?.toLowerCase() === user.toLowerCase() && (c.parents?.length ?? 1) < 2;
  const add = (c, full, merged) => {
    const at = new Date(c.commit.author.date), d = localDay(at), subject = c.commit.message.split('\n')[0];
    if (d < first || d > last || shas.has(c.sha)) return;
    shas.add(c.sha);
    // The same work after a rebase keeps its author time and subject
    const key = `${full}\n${+at}\n${subject}`, old = work.get(key);
    if (old) { if (merged) old.m = 1; return; }
    const row = { h: c.sha.slice(0, 9), d, at: +at, ...describe(subject), m: merged ? 1 : 0, u: `https://github.com/${full}/commit/${c.sha}` };
    work.set(key, row);
    if (!repos.has(full)) repos.set(full, []);
    repos.get(full).push(row);
  };
  // The first page says how many there are; the rest load three at a time. Only a failed first commit search ends the run.
  const search = async (kind, q, each, label, maxPages = 10) => {
    const page = async n => check(await get(`/search/${kind}?q=${encodeURIComponent(q)}&per_page=100&page=${n}`), hasToken);
    let one;
    try { one = await page(1); } catch (e) { if (kind === 'commits') throw e; notes.push(`The ${label} could not be read: ${e.message}`); return; }
    const total = one.total_count, pages = Math.min(maxPages, Math.ceil(total / 100)), got = [one], todo = Array.from({ length: Math.max(0, pages - 1) }, (_, k) => k + 2);
    let failed = null, read = 1;
    const next = async () => { for (let n; !failed && (n = todo.shift());) { try { got[n - 1] = await page(n); progress(`Reading your ${label}: page ${++read} of ${pages}`); } catch (e) { failed = e; } } };
    await Promise.all([next(), next(), next()]);
    for (const b of got) if (b) { b.items.forEach(each); if (b.incomplete_results) notes.push('GitHub returned an incomplete result. Run it again to be sure.'); }
    if (failed) notes.push(`Not all ${label} were read, so some work is missing. ${failed.message}`);
    else if (total > pages * 100) notes.push(`Only the first ${(pages * 100).toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')} ${label} were read, so some work is missing.`);
  };
  progress('Reading your commits');
  // One day more on each side: GitHub searches in UTC, the page uses the viewer's days
  await search('commits', `author:${user} author-date:${shift(first, -1)}..${shift(last, 1)}`, c => mine(c) && add(c, c.repository.full_name, true), 'commits');
  progress('Reading your pull requests');
  const pulls = [], put = merged => p => pulls.push({ full: p.repository_url.split('/repos/')[1], n: p.number, merged });
  await search('issues', `type:pr is:open author:${user} updated:>=${first} created:<=${shift(last, 1)}`, put(false), 'open pull requests', hasToken ? 10 : 1);
  await search('issues', `type:pr is:merged author:${user} merged:>=${first} created:<=${shift(last, 1)}`, put(true), 'merged pull requests', hasToken ? 10 : 1);
  let skipped = 0, stop = false, done = 0;
  const read = async p => {
    if (stop) { skipped++; return; }
    const call = async path => { const r = await get(path); if (r.left <= 1) stop = true; return r; };
    if (p.merged) {
      // Work merged into the default branch is already in the commit search
      const r = await call(`/repos/${p.full}/pulls/${p.n}`);
      if (r.status !== 200) { skipped++; return; }
      if (r.body.base.ref === r.body.base.repo.default_branch) return;
      if (stop) { skipped++; return; }
    }
    for (let page = 1; page <= 3; page++) {
      const r = await call(`/repos/${p.full}/pulls/${p.n}/commits?per_page=100&page=${page}`);
      if (r.status !== 200) { skipped++; return; }
      p.commits = (p.commits || []).concat(r.body);
      if (r.body.length < 100) break;
      if (stop) { skipped++; break; }
    }
  };
  const queue = pulls.slice(), worker = async () => { for (let p; (p = queue.shift());) { await read(p); progress(`Reading pull requests: ${++done} of ${pulls.length}`); } };
  await Promise.all(Array.from({ length: 5 }, worker));
  for (const p of pulls.sort((a, b) => b.merged - a.merged)) for (const c of p.commits || []) if (mine(c)) add(c, p.full, p.merged);
  if (skipped) notes.push(`${skipped} pull request${skipped === 1 ? ' was' : 's were'} not read${hasToken ? '' : ' because of GitHub\'s limit without a token'}, so some work may be missing.`);
  const names = [...repos.keys()], short = f => f.split('/')[1];
  const list = [...repos].map(([full, commits]) => ({ name: names.filter(n => short(n) === short(full)).length > 1 ? full : short(full), remote: true, commits: commits.sort((a, b) => a.at - b.at).map(({ at, ...c }) => c) })).sort((a, b) => b.commits.length - a.commits.length);
  notes.push('"Merged" means on the default branch, or in a pull request that was merged.', `Read from GitHub${hasToken ? '' : ', public repositories only'}. Work that is not on GitHub, or on a branch without a pull request, is not here.`);
  return list.length ? summarise(month, last < today ? last : today, list, [...new Set(notes)]) : null;
}
