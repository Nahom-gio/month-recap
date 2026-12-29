// Writes demo/index.html from made-up projects. The same page every time.
import fs from 'node:fs';
import { summarise, lastDay } from '../collect.js';
import { render } from '../page.js';
let seed = 7;
const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
const WORK = {
  'recipe-app': [0.7, 'Search', ['Search recipes by ingredient', 'Rank exact matches first', 'Remember recent searches'], 'Shopping list', ['Group the list by aisle', 'Merge duplicate ingredients', 'Share a list with a link'], 'Interface', ['Bigger tap targets on phones', 'Show a photo while cooking', 'Keep the screen awake in cook mode']],
  'recipe-api': [0.55, 'Search', ['Index ingredients in two languages', 'Return results in pages'], 'Imports', ['Import a recipe from a web page', 'Refuse files over 5 MB', 'Read fractions such as one half'], 'Accounts', ['Sign in with an email link', 'Delete an account and its data']],
  'garden-sensor': [1, 'Readings', ['Average soil moisture over an hour', 'Save readings while offline'], 'Alerts', ['Warn when the soil is dry', 'Send one alert a day at most']],
};
const make = (month, scale) => {
  const n = +lastDay(month).slice(8), repos = Object.entries(WORK).map(([name, [share, ...pairs]], i) => {
    const commits = Array.from({ length: Math.round([46, 33, 14][i] * scale) }, () => {
      let day = 1 + rnd(n); const wd = new Date(+month.slice(0, 4), month.slice(5) - 1, day).getDay();
      if ((wd === 0 || wd === 6) && rnd(4)) day = Math.max(1, day - 2);
      const p = rnd(pairs.length / 2) * 2, list = pairs[p + 1];
      return { h: Array.from({ length: 9 }, () => rnd(16).toString(16)).join(''), d: `${month}-${String(day).padStart(2, '0')}`, s: list[rnd(list.length)], t: pairs[p], m: 0, l: i === 2 ? 1 : undefined };
    }).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    commits.forEach((c, j) => { c.m = j < commits.length * share || rnd(5) === 0 ? 1 : 0; });
    return { name, remote: i !== 2, branch: 'main', commits };
  });
  return summarise(month, lastDay(month), repos);
};
fs.writeFileSync(new URL('./index.html', import.meta.url), render([make('2026-10', 1), make('2026-09', 0.7), make('2026-08', 0.85)], { sample: true }));
