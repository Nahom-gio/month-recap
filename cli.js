#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { collect, localDay } from './collect.js';
import { render, MARK } from './page.js';

const HELP = `month-recap: a private monthly report of your git commits

  month-recap [options] [folder ...]     folders to search
                                         (default: your home folder)

  -m, --month YYYY-MM     a month, can be repeated (default: this month)
  -l, --last N            the last N months, this one included
      --all               every month you have commits in
  -a, --author EMAIL      your commit email, can be repeated
                          (default: each repository's git user.email)
  -b, --branch REPO=NAME  branch that counts as merged, can be repeated
                          (default: the remote's default branch)
  -d, --depth N           how many folders deep to search (default: 6)
  -o, --out FILE          page to write (default: month-recap.html)
      --open              open the page when it is ready
  -h, --help

Settings can also go in month-recap.json in the current folder:
  { "folders": [], "authors": [], "branches": {}, "names": {} }

Nothing is uploaded. Repositories are only read.`;
const fail = m => { console.error(`month-recap: ${m}`); process.exit(1); };
let args;
try {
  args = parseArgs({ allowPositionals: true, options: { month: { type: 'string', short: 'm', multiple: true }, last: { type: 'string', short: 'l' }, all: { type: 'boolean' }, author: { type: 'string', short: 'a', multiple: true }, branch: { type: 'string', short: 'b', multiple: true }, depth: { type: 'string', short: 'd' }, out: { type: 'string', short: 'o' }, open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
} catch (e) { fail(`${e.message}\nRun month-recap --help for the options.`); }
const { values: v, positionals } = args;
if (v.help) { console.log(HELP); process.exit(0); }

let config = {};
if (fs.existsSync('month-recap.json')) try { config = JSON.parse(fs.readFileSync('month-recap.json', 'utf8')); } catch (e) { fail(`month-recap.json is not valid JSON: ${e.message}`); }
const whole = (x, name) => /^[1-9]\d?$/.test(x) ? +x : fail(`${name} must be a number from 1 to 99`);
let months = v.month || [localDay().slice(0, 7)];
if (v.last) { const now = new Date(); months = Array.from({ length: whole(v.last, '--last') }, (_, i) => localDay(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7)); }
for (const m of months) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) fail(`"${m}" is not a month. Use YYYY-MM, for example 2026-01.`);
if (v.all && (v.last || v.month)) fail('use --all on its own, without --last or --month');
const branches = { ...config.branches };
for (const b of v.branch || []) { const i = b.indexOf('='); if (i < 1) fail(`--branch needs REPO=NAME, not "${b}"`); branches[b.slice(0, i)] = b.slice(i + 1); }
const dirs = positionals.length ? positionals : config.folders?.length ? config.folders : [os.homedir()];
for (const d of dirs) if (!fs.existsSync(d)) fail(`folder not found: ${d}`);
const out = path.resolve(v.out || 'month-recap.html');
if (fs.existsSync(out) && !fs.readFileSync(out, 'utf8').includes(MARK)) fail(`${out} exists and was not made by month-recap. Choose another name with --out.`);

console.error(`Searching ${dirs.map(d => path.resolve(d)).join(', ')} ...`);
const r = await collect({ dirs, months: v.all ? 'all' : [...new Set(months)], authors: v.author || config.authors || [], branches, names: config.names || {}, depth: v.depth ? whole(v.depth, '--depth') : 6 }).catch(e => fail(e.code === 'ENOENT' ? 'git was not found. Install it from https://git-scm.com' : e.message));
r.warnings.forEach(w => console.error(`note: ${w}`));
if (!r.scanned) fail('no git repositories found. Pass a folder, or search deeper with --depth.');
if (!r.months.length) fail(`none of your commits found in ${r.scanned} repositories ${v.all ? '' : `for ${months.join(', ')}`}. If you commit with another email, pass it with --author.`);
fs.writeFileSync(out, render(r.months, { view: v.all ? 'all' : undefined }));
for (const m of r.months) { const c = m.repos.flatMap(x => x.commits); console.log(`${m.month}: ${c.length} commits, ${c.filter(x => x.m).length} merged, ${m.repos.length} repositories`); }
if (v.all) console.log(`All time: ${r.months.flatMap(m => m.repos.flatMap(x => x.commits)).length} commits in ${r.months.length} months`);
console.log(`Page: ${out}`);
if (v.open) { const [cmd, a] = process.platform === 'win32' ? ['explorer.exe', [out]] : process.platform === 'darwin' ? ['open', [out]] : ['xdg-open', [out]]; spawn(cmd, a, { detached: true, stdio: 'ignore' }).on('error', () => console.error('note: could not open the page, open it yourself')).unref(); }
