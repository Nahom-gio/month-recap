// Reads commits with git. Never writes to a repository and never uses the network.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const run = promisify(execFile);
const git = async (dir, ...args) =>
  (await run('git', ['-C', dir, ...args], { maxBuffer: 1 << 30, windowsHide: true })).stdout.trim();
const tryGit = (...args) => git(...args).catch(() => '');
const SKIP = new Set(['node_modules', 'AppData', 'Library', 'vendor']);
const TYPES = { feat: 'Features', fix: 'Fixes', docs: 'Documentation', test: 'Tests', refactor: 'Refactoring', perf: 'Performance', style: 'Style', chore: 'Maintenance', build: 'Maintenance', ci: 'Maintenance', revert: 'Reverts' };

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

export function describe(subject) {
  const m = subject.match(/^(\w+)(?:\(([^)]*)\))?!?:\s+(.+)$/);
  const known = m && (m[2] || TYPES[m[1].toLowerCase()]);
  const text = (known ? m[3] : subject) || '(no message)';
  const theme = /^revert\b/i.test(subject) ? 'Reverts' : m?.[2] ? m[2] : (m && TYPES[m[1].toLowerCase()]) || 'Other work';
  return { s: text[0].toUpperCase() + text.slice(1), t: theme[0].toUpperCase() + theme.slice(1), k: subject.match(/\b[A-Z][A-Z0-9]+-\d+\b/)?.[0] };
}

async function mergeBranch(dir, remote, wanted) {
  const options = [wanted && `origin/${wanted}`, wanted, remote && await tryGit(dir, 'rev-parse', '--abbrev-ref', 'origin/HEAD'),
    ...(remote ? ['origin/main', 'origin/master'] : []), 'main', 'master', 'HEAD'];
  for (const b of options) if (b && b !== 'origin/HEAD' && await tryGit(dir, 'rev-parse', '--verify', '--quiet', `${b}^{commit}`)) return b;
}

async function readRepo({ dir, remote }, first, last, opt) {
  const own = (await tryGit(dir, 'config', 'user.email')).toLowerCase();
  const authors = new Set((opt.authors.length ? opt.authors : [own]).filter(Boolean).map(a => a.toLowerCase()));
  // Named refs only: --all would also count stashes
  const log = await tryGit(dir, 'log', '--branches', '--remotes', '--tags', '--no-merges', `--since=${first}T00:00:00`, '--date=short', '--format=%H%x1f%ae%x1f%ad%x1f%at%x1f%s');
  const mine = log.split('\n').map(l => l.split('\x1f')).filter(([, email, d]) => d >= first && d <= last && authors.has(email.toLowerCase()));
  if (!mine.length) return;
  const base = path.basename(dir), id = remote?.slug || base;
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
  return { name: opt.names[id] || opt.names[base] || id.split('/').pop(), remote: !!remote, branch: branch.replace(/^origin\//, ''), wantedMissing: wanted && branch.replace(/^origin\//, '') !== wanted ? wanted : undefined, commits };
}

const pad = n => String(n).padStart(2, '0');
export const lastDay = month => `${month}-${new Date(+month.slice(0, 4), +month.slice(5), 0).getDate()}`;
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plural = (n, w, many = w + 's') => `${n} ${n === 1 ? w : many}`;

export function summarise(month, through, repos) {
  const all = repos.flatMap(r => r.commits), merged = all.filter(c => c.m).length, days = new Set(all.map(c => c.d)).size;
  const when = new Date(+month.slice(0, 4), month.slice(5) - 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const count = {};
  for (const c of all) count[c.t] = (count[c.t] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const recap = [`${plural(all.length, 'commit')} in ${plural(repos.length, 'repository', 'repositories')} during ${when}.`,
    ...repos.slice(0, 6).map(r => `- ${r.name}: ${plural(r.commits.length, 'commit')}, ${r.commits.filter(c => c.m).length} merged`),
    `Main themes: ${top.map(([t, n]) => `${t} (${n})`).join(', ')}.`,
    `Total: ${plural(all.length, 'commit')} (${merged} merged) on ${plural(days, 'active day')}.`].join('\n');
  const notes = [], open = all.length - merged, local = repos.filter(r => r.remote).flatMap(r => r.commits).filter(c => c.l).length, alone = repos.filter(r => !r.remote).map(r => r.name);
  if (open) notes.push(`${plural(open, 'commit is', 'commits are')} not on the main branch yet. Squash-merged work can also show here.`);
  if (local) notes.push(`${plural(local, 'commit is', 'commits are')} only on this computer, not pushed.`);
  if (alone.length) notes.push(`No remote, so no online backup: ${alone.join(', ')}.`);
  notes.push('Merge status comes from your local copies. Run git fetch first for the latest.');
  return { month, through, recap, notes, repos };
}

export async function collect({ dirs, months, authors = [], branches = {}, names = {}, depth = 4, today = localDay() }) {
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
  const list = [...unique.values()], result = [], missing = new Set();
  for (const month of months) {
    const last = lastDay(month), repos = [];
    for (let i = 0; i < list.length; i += 6) repos.push(...await Promise.all(list.slice(i, i + 6).map(r => readRepo(r, `${month}-01`, last, { authors, branches, names }))));
    let kept = repos.filter(Boolean).sort((a, b) => b.commits.length - a.commits.length);
    const same = (a, b) => a.d === b.d && a.s === b.s;
    kept = kept.filter((r, i) => r.remote || !kept.some((q, j) => (j < i || q.remote) && q !== r && r.commits.every(c => q.commits.some(x => same(c, x))) && warnings.push(`Skipped ${r.name}: a copy of ${q.name}`)));
    for (const r of kept) { if (r.wantedMissing) missing.add(`${r.name}: branch "${r.wantedMissing}" not found, used "${r.branch}"`); delete r.wantedMissing; }
    if (kept.length) result.push(summarise(month, last < today ? last : today, kept));
  }
  return { months: result, warnings: [...new Set([...warnings, ...missing])], scanned: list.length };
}
