import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { collect, parseRemote, describe, lastDay } from '../collect.js';
import { render } from '../page.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'month-recap-'));
fs.writeFileSync(path.join(root, 'empty.gitconfig'), '');
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const env = (day, email) => ({ ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'empty.gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_COMMITTER_NAME: 'A', GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: `${day}T12:00:00`, GIT_COMMITTER_DATE: `${day}T12:00:00` });
const g = (dir, args, day = '2026-03-10', email = 'me@example.com') => execFileSync('git', ['-C', dir, ...args], { env: env(day, email), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const commit = (dir, msg, day, email) => { fs.appendFileSync(path.join(dir, 'f.txt'), msg + '\n'); g(dir, ['add', '.'], day, email); g(dir, ['commit', '-m', msg], day, email); };
const repo = name => { const d = path.join(root, name); fs.mkdirSync(d, { recursive: true }); g(d, ['init', '-b', 'main']); g(d, ['config', 'user.email', 'me@example.com']); return d; };
const march = (dirs, more = {}) => collect({ dirs, months: ['2026-03'], today: '2026-04-02', ...more });

test('merged, unmerged, other people, other months, stashes', async () => {
  const d = repo('one/app');
  commit(d, 'feat: old', '2026-02-27'); commit(d, 'feat(search): first', '2026-03-01'); commit(d, 'fix: theirs', '2026-03-02', 'you@example.com');
  g(d, ['checkout', '-b', 'topic']); commit(d, 'fix: ABC-12 open work', '2026-03-31');
  fs.appendFileSync(path.join(d, 'f.txt'), 'wip'); g(d, ['stash']);
  const { months: [m] } = await march([path.join(root, 'one')]);
  assert.deepEqual(m.repos[0].commits.map(c => [c.s, c.t, c.m, c.k]), [['First', 'Search', 1, undefined], ['ABC-12 open work', 'Fixes', 0, 'ABC-12']]);
  assert.match(m.recap, /2 commits \(1 merged\) on 2 active days/);
});
test('all time finds every month in one pass', async () => {
  const r = await march([path.join(root, 'one')], { months: 'all' });
  assert.deepEqual(r.months.map(m => [m.month, m.repos[0].commits.length]), [['2026-02', 1], ['2026-03', 2]]);
});
test('a rebased copy counts once and the merged copy wins', async () => {
  const d = repo('two/app');
  commit(d, 'base', '2026-02-01'); g(d, ['checkout', '-b', 'topic']); commit(d, 'feat: work', '2026-03-05');
  const sha = g(d, ['rev-parse', 'HEAD']); g(d, ['checkout', 'main']); g(d, ['commit', '--allow-empty', '-m', 'x'], '2026-02-02'); g(d, ['cherry-pick', sha], '2026-03-06');
  const { months: [m] } = await march([d]);
  assert.equal(m.repos[0].commits.length, 1); assert.equal(m.repos[0].commits[0].m, 1);
});
test('worktrees of one repository count once', async () => {
  const d = repo('three/app'); commit(d, 'feat: a', '2026-03-05'); g(d, ['worktree', 'add', '../app-copy', '-b', 'copy']);
  const r = await march([path.join(root, 'three')]);
  assert.equal(r.scanned, 1); assert.equal(r.months[0].repos.length, 1);
});
test('links only for pushed commits, and no credentials', async () => {
  const d = repo('four/app'); commit(d, 'feat: pushed', '2026-03-05');
  g(d, ['remote', 'add', 'origin', 'https://bob:s3cret@github.com/acme/app.git']); g(d, ['update-ref', 'refs/remotes/origin/main', 'HEAD']); commit(d, 'feat: local', '2026-03-06');
  const r = await march([d]), [a, b] = r.months[0].repos[0].commits;
  assert.match(a.u, /^https:\/\/github\.com\/acme\/app\/commit\/[0-9a-f]{40}$/);
  assert.equal(b.u, undefined); assert.equal(b.l, 1); assert.equal(b.m, 0);
  assert.ok(!JSON.stringify(r).includes('s3cret'));
  const w = await march([d], { branches: { app: 'nope' } }); assert.match(w.warnings.join(), /"nope" not found/);
});
test('warns about copies that are out of date', async () => {
  const d = repo('five/app'); commit(d, 'feat: a', '2026-03-05'); g(d, ['remote', 'add', 'origin', 'https://github.com/acme/app.git']);
  const head = path.join(d, '.git/FETCH_HEAD'), fetched = day => { fs.writeFileSync(head, ''); const t = new Date(`${day}T12:00`); fs.utimesSync(head, t, t); };
  const text = async more => { const r = await march([d], more); return [r.warnings.join(), r.months.flatMap(m => m.notes).join(), JSON.stringify(r.months)]; };
  assert.equal((await text())[0], '', 'never fetched: nothing to say');
  fetched('2026-03-16'); const [warn, note, page] = await text();
  assert.match(warn, /last fetched 2026-03-16.*git -C .* fetch/); assert.match(note, /May be missing newer work: app \(last fetched 16 March 2026\)/); assert.ok(!page.includes(path.basename(root)), 'no folder names in the page');
  assert.match((await text({ months: ['2026-04'], today: '2026-04-20' }))[0], /may be missing/, 'also when nothing was found');
  assert.equal((await text({ today: '2026-03-17' }))[0], ''); fetched('2026-04-01'); assert.equal((await text())[0], '');
});
test('a commit message cannot inject markup into the page', () => {
  const html = render([{ month: '2026-03', repos: [{ name: 'x', commits: [{ s: '</script><img src=x onerror=1> $& \u2028' }] }] }]);
  assert.equal(html.split('</script>').length, 2); assert.ok(!html.includes('<img src=x')); assert.ok(html.includes('$&'));
});
test('remotes, subjects and dates', () => {
  assert.deepEqual(parseRemote('git@github.com:a/b.git'), { host: 'github.com', slug: 'a/b' });
  assert.deepEqual(parseRemote('ssh://git@gitlab.example.org:22/g/s/p.git'), { host: 'gitlab.example.org', slug: 'g/s/p' });
  assert.equal(parseRemote('C:\\repos\\b'), null); assert.equal(parseRemote('/srv/b.git'), null);
  assert.equal(describe('Note: not a type').s, 'Note: not a type'); assert.equal(describe('').s, '(no message)'); assert.equal(describe('Revert "x"').t, 'Reverts');
  assert.equal(lastDay('2028-02'), '2028-02-29');
});
test('command line: clear errors, and never overwrites a foreign file', () => {
  const cli = path.resolve('cli.js'), d = path.join(root, 'one'), out = path.join(root, 'o.html');
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8' });
  fs.writeFileSync(out, 'mine'); assert.match(run('-m', '2026-03', '-o', out, d).stderr, /not made by month-recap/); assert.equal(fs.readFileSync(out, 'utf8'), 'mine');
  fs.rmSync(out); assert.equal(run('-m', '2026-03', '-o', out, d).status, 0); assert.equal(run('-m', '2026-03', '-o', out, d).status, 0);
  assert.match(run('-m', '2026-13', d).stderr, /not a month/); assert.match(run('-m', '2020-01', d).stderr, /none of your commits/); assert.match(run('--all', '--last', '2', d).stderr, /on its own/); assert.match(run('--all', '-o', out, d).stdout, /All time: 3 commits in 2 months/); assert.match(run('nowhere').stderr, /folder not found/);
});
