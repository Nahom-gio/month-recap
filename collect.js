// Reads commits with git. Never writes to a repository and never uses the network.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { describe, summarise, lastDay, localDay } from './summary.js';

export { describe, summarise, lastDay, localDay };

const run = promisify(execFile);
const git = async (dir, ...args) =>
  (await run('git', ['-C', dir, ...args], { maxBuffer: 1 << 30, windowsHide: true })).stdout.trim();
const tryGit = (...args) => git(...args).catch(() => '');
const SKIP = new Set(['node_modules', 'AppData', 'Library', 'vendor']);

export function findRepos(root, depth = 4) {
  const found = [];
  const walk = (dir, left) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some(e => e.name === '.git')) found.push(dir);
    if (left > 0) for (const e of entries)
      if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), left - 1);
  };
  walk(path.resolve(root), depth);
  return found;
}

// "git@host:a/b.git" or "https://user:secret@host/a/b" -> { host, slug }, without any credentials
export function parseRemote(url) {
  const m = url.match(/^(?:https?|ssh|git):\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/) || url.match(/^(?:[^/@]+@)?([^/:]{2,}):(?!\\)(.+?)(?:\.git)?\/?$/);
  return m ? { host: m[1], slug: m[2] } : null;
}

async function mergeBranch(dir, remote, wanted) {
  const options = [wanted && `origin/${wanted}`, wanted, remote && await tryGit(dir, 'rev-parse', '--abbrev-ref', 'origin/HEAD'),
    ...(remote ? ['origin/main', 'origin/master'] : []), 'main', 'master', 'HEAD'];
  for (const b of options) if (b && b !== 'origin/HEAD' && await tryGit(dir, 'rev-parse', '--verify', '--quiet', `${b}^{commit}`)) return b;
}

// The day this copy last heard from its remote. A push does not count: it brings nothing in.
function lastFetch(common) {
  for (const f of ['FETCH_HEAD', 'logs/refs/remotes/origin/HEAD']) try { return localDay(fs.statSync(path.join(common, f)).mtime); } catch { /* try the next one */ }
}
// Two days or more before the end of the period, so a fetch yesterday is fine
const isStale = (r, through) => { const [y, m, d] = through.split('-').map(Number); return !!r.fetched && r.fetched < localDay(new Date(y, m - 1, d - 1)); };

// One pass per repository, however many months are asked for
async function readRepo({ dir, remote, common }, first, last, opt) {
  const own = (await tryGit(dir, 'config', 'user.email')).toLowerCase();
  const authors = new Set((opt.authors.length ? opt.authors : [own]).filter(Boolean).map(a => a.toLowerCase()));
  // Named refs only: --all would also count stashes
  const log = await tryGit(dir, 'log', '--branches', '--remotes', '--tags', '--no-merges', ...(first ? [`--since=${first}T00:00:00`] : []), '--date=short', '--format=%H%x1f%ae%x1f%ad%x1f%at%x1f%s');
  const mine = log.split('\n').map(l => l.split('\x1f')).filter(([, email, d]) => (!first || d >= first) && d <= last && authors.has(email.toLowerCase()));
  const base = path.basename(dir), id = remote?.slug || base, fetched = remote ? lastFetch(common) : undefined;
  const name = opt.names[id] || opt.names[base] || id.split('/').pop();
  if (!mine.length) {
    // Nothing found, but recently active: an old copy may be the reason
    const recent = first && fetched && await tryGit(dir, 'log', '--branches', '--remotes', '--no-merges', `--since=${localDay(new Date(new Date(`${first}T12:00`) - 60 * 864e5))}`, '--format=%ae');
    return recent && recent.toLowerCase().split('\n').some(e => authors.has(e)) ? { name, remote: true, dir, fetched, commits: [] } : undefined;
  }
  const wanted = opt.branches[id] || opt.branches[id.split('/').pop()];
  const branch = await mergeBranch(dir, remote, wanted);
  const merged = new Set((await tryGit(dir, 'rev-list', branch)).split('\n'));
  const pushed = new Set(remote ? (await tryGit(dir, 'rev-list', '--remotes')).split('\n') : []);
  // A rebase or cherry-pick keeps the author date and subject: count the work once, merged copy first
  const seen = new Map();
  for (const [h, , d, at, s] of mine) {
    const c = { h, d, at: +at, subject: s, m: merged.has(h) ? 1 : 0, p: pushed.has(h) }, old = seen.get(at + s);
    if (!old || c.m > old.m || (c.m === old.m && c.p && !old.p)) seen.set(at + s, c);
  }
  const web = remote && (/github/i.test(remote.host) ? '/commit/' : /gitlab/i.test(remote.host) ? '/-/commit/' : null);
  const commits = [...seen.values()].sort((a, b) => a.at - b.at).map(c => ({
    h: c.h.slice(0, 9), d: c.d, ...describe(c.subject), m: c.m,
    u: web && c.p ? `https://${remote.host}/${remote.slug}${web}${c.h}` : undefined, l: c.p ? undefined : 1 }));
  return { name, dir, fetched, remote: !!remote, branch: branch.replace(/^origin\//, ''), wantedMissing: wanted && branch.replace(/^origin\//, '') !== wanted ? wanted : undefined, commits };
}

export async function collect({ dirs, months, authors = [], branches = {}, names = {}, depth = 6, today = localDay() }) {
  const warnings = [], unique = new Map();
  for (const dir of new Set(dirs.flatMap(d => findRepos(d, depth)))) {
    const common = await git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir').catch(e => { warnings.push(`Skipped ${dir}: ${(e.stderr || e.message).trim().split('\n')[0]}`); });
    if (!common) continue;
    const remote = parseRemote(await tryGit(dir, 'remote', 'get-url', 'origin'));
    const key = remote ? `${remote.host}/${remote.slug}`.toLowerCase() : common; // worktrees share a common dir
    const old = unique.get(key);
    if (old) { if (old.common !== common) warnings.push(`Skipped ${dir}: another copy of ${old.dir}`); continue; }
    unique.set(key, { dir: path.basename(common) === '.git' ? path.dirname(common) : dir, remote, common });
  }
  const list = [...unique.values()], result = [], missing = new Set(), read = [];
  const all = months === 'all', wanted = all ? [] : [...months].sort();
  for (let i = 0; i < list.length; i += 6) read.push(...await Promise.all(list.slice(i, i + 6).map(r => readRepo(r, all ? null : `${wanted[0]}-01`, all ? today : lastDay(wanted.at(-1)), { authors, branches, names }))));
  const found = read.filter(Boolean);
  for (const month of all ? [...new Set(found.flatMap(r => r.commits.map(c => c.d.slice(0, 7))))].sort() : wanted) {
    const last = lastDay(month);
    let kept = found.map(r => ({ ...r, commits: r.commits.filter(c => c.d.startsWith(month)) })).filter(r => r.commits.length).sort((a, b) => b.commits.length - a.commits.length);
    const same = (a, b) => a.d === b.d && a.s === b.s;
    kept = kept.filter((r, i) => r.remote || !kept.some((q, j) => (j < i || q.remote) && q !== r && r.commits.every(c => q.commits.some(x => same(c, x))) && warnings.push(`Skipped ${r.name}: a copy of ${q.name}`)));
    for (const r of kept) { if (r.wantedMissing) missing.add(`${r.name}: branch "${r.wantedMissing}" not found, used "${r.branch}"`); delete r.wantedMissing; }
    const through = last < today ? last : today, old = kept.filter(r => isStale(r, through));
    const day = d => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const notes = old.length ? [`May be missing newer work: ${old.map(r => `${r.name} (last fetched ${day(r.fetched)})`).join(', ')}. Run git fetch there, then make this page again.`] : undefined;
    if (kept.length) result.push(summarise(month, through, kept.map(({ dir, fetched, ...r }) => r), notes));
  }
  const end = all || lastDay(wanted.at(-1)) > today ? today : lastDay(wanted.at(-1));
  for (const r of found) if (isStale(r, end)) missing.add(`${r.name} may be missing newer work: last fetched ${r.fetched}. To update it: git -C "${r.dir}" fetch`);
  return { months: result, warnings: [...new Set([...warnings, ...missing])], scanned: list.length };
}
