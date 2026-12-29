import test from 'node:test';
import assert from 'node:assert/strict';
import { collectGitHub, browserGet } from '../app/github.js';
const c = (sha, msg, date = '2026-03-10T12:00:00Z', login = 'Ann', parents = 1) => ({ sha: sha.repeat(40), author: login && { login }, parents: Array(parents).fill({}), commit: { message: msg, author: { date } } });
const pr = (n, repo = 'o/app') => ({ number: n, repository_url: `https://api.github.com/repos/${repo}` });
const fake = (over = {}) => { const calls = []; const get = async path => {
  calls.push(path); const q = decodeURIComponent(path), ok = (body, left = 50) => ({ status: 200, body, left });
  for (const [k, v] of Object.entries(over)) if (q.includes(k)) return typeof v === 'function' ? v(q) : ok(v);
  if (q.startsWith('/search/')) return ok({ total_count: 0, items: [] });
  return ok([]); }; return { get, calls }; };
const items = (...x) => ({ total_count: x.length, items: x });
const run = (f, more) => collectGitHub({ get: f.get, user: 'ann', month: '2026-03', today: '2026-04-05', ...more });

test('default branch, open and merged pull requests, duplicates, others and merge commits', async () => {
  const on = c('a', 'feat(search): on main'), repository = { full_name: 'o/app' };
  const f = fake({ '/search/commits': items({ ...on, repository }, { ...c('b', 'Merge x', undefined, 'Ann', 2), repository }, { ...c('9', 'too early', '2026-02-20T12:00:00Z'), repository }),
    'is:open': items(pr(1)), 'is:merged': items(pr(2), pr(3)),
    '/pulls/2?': [], '/pulls/1/commits': [on, c('c', 'fix: open'), c('d', 'fix: theirs', undefined, 'bob'), c('e', 'fix: unlinked', undefined, null)],
    '/pulls/2/commits': [c('f', 'fix: on develop')], '/pulls/2': { base: { ref: 'develop', repo: { default_branch: 'main' } } }, '/pulls/3': { base: { ref: 'main', repo: { default_branch: 'main' } } } });
  const r = await run(f);
  assert.deepEqual(r.repos[0].commits.map(x => [x.s, x.m]).sort(), [['On develop', 1], ['On main', 1], ['Open', 0]]);
  assert.ok(!f.calls.some(p => p.includes('/pulls/3/commits')), 'squash-merged work is not counted twice');
});
test('stops at the limit and says what is missing', async () => {
  const f = fake({ 'is:open': items(...Array.from({ length: 12 }, (_, i) => pr(i + 1))), '/commits?per_page': () => ({ status: 200, body: [c('a', 'x')], left: 1 }) });
  const r = await run(f); assert.match(r.notes.join(), /\d+ pull requests were not read/); assert.ok(f.calls.length < 10);
});
test('a limit reached halfway keeps what was read', async () => {
  const item = (s, m) => ({ ...c(s, m), repository: { full_name: 'o/app' } }), limit = () => ({ status: 403, body: {}, left: 0, reset: 0 });
  const r = await run(fake({ 'page=2': limit, 'is:merged': limit, '/search/commits': { total_count: 150, items: [item('a', 'one')] } }));
  assert.equal(r.repos[0].commits.length, 1); assert.match(r.notes.join(), /Not all commits were read/); assert.match(r.notes.join(), /merged pull requests could not be read/);
});
test('clear errors, and nothing found', async () => {
  const bad = (status, extra) => run(fake({ '/search/commits': () => ({ status, body: {}, left: 5, ...extra }) }));
  await assert.rejects(bad(401), /did not accept the token/); await assert.rejects(bad(403, { left: 0, reset: Date.now() / 1000 + 100 }), /in 2 minutes, or add a token/); await assert.rejects(bad(422), /does not know/); await assert.rejects(bad(500), /\(500\)/);
  await assert.rejects(run(fake(), { user: 'a b&c' }), /not a GitHub username/); assert.equal(await run(fake()), null);
});
test('the token goes only to GitHub, in a header', async () => {
  let seen; await browserGet('tok', async (u, o) => { seen = [u, o]; return { status: 200, headers: new Map(), json: async () => ({}) }; })('/user');
  assert.equal(seen[0], 'https://api.github.com/user'); assert.equal(seen[1].headers.Authorization, 'Bearer tok'); assert.equal(seen[1].credentials, 'omit');
});
