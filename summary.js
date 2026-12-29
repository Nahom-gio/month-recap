// Shared by the command line and the web version: no Node or browser APIs
const TYPES = { feat: 'Features', fix: 'Fixes', docs: 'Documentation', test: 'Tests', refactor: 'Refactoring', perf: 'Performance', style: 'Style', chore: 'Maintenance', build: 'Maintenance', ci: 'Maintenance', revert: 'Reverts' };

export function describe(subject) {
  const m = subject.match(/^(\w+)(?:\(([^)]*)\))?!?:\s+(.+)$/);
  const known = m && (m[2] || TYPES[m[1].toLowerCase()]);
  const text = (known ? m[3] : subject) || '(no message)';
  const theme = /^revert\b/i.test(subject) ? 'Reverts' : m?.[2] ? m[2] : (m && TYPES[m[1].toLowerCase()]) || 'Other work';
  return { s: text[0].toUpperCase() + text.slice(1), t: theme[0].toUpperCase() + theme.slice(1), k: subject.match(/\b[A-Z][A-Z0-9]+-\d+\b/)?.[0] };
}

const pad = n => String(n).padStart(2, '0');
export const lastDay = month => `${month}-${new Date(+month.slice(0, 4), +month.slice(5), 0).getDate()}`;
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plural = (n, w, many = w + 's') => `${n} ${n === 1 ? w : many}`;

export function summarise(month, through, repos, extraNotes) {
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
  notes.push(...(extraNotes || ['Merge status comes from your local copies. Run git fetch first for the latest.']));
  return { month, through, recap, notes, repos };
}
