import fs from 'node:fs';
const template = new URL('./template.html', import.meta.url);
export const MARK = '<!-- made by month-recap -->';
// "<" is escaped so that a commit message can never close the script element
export const render = (months, { sample = false, view } = {}) => {
  const json = JSON.stringify({ sample, view, months }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return fs.readFileSync(template, 'utf8').replace('"__DATA__"', () => json);
};
