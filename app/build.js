// Writes app/index.html from template.html, so both versions share one page.
import fs from 'node:fs';
import { login } from './config.js';
let t = fs.readFileSync(new URL('../template.html', import.meta.url), 'utf8').replace(/\r/g, '');
const rep = (a, b) => { if (!t.includes(a)) throw new Error(`template.html changed, not found: ${a}`); t = t.replace(a, () => b); };
rep('"__DATA__"', 'null');
rep("script-src 'unsafe-inline'", `script-src 'self' 'unsafe-inline'; connect-src https://api.github.com${login.exchange ? ` ${new URL(login.exchange).origin}` : ''}; form-action 'none'; base-uri 'none'`);
rep('<label>Month <select id="month"></select></label>', '<a href="https://github.com/Nahom-gio/month-recap">Code and private version</a><select id="month" hidden></select>');
rep('Loading your recap…', 'Your git commits, month by month');
rep('<option value="l">Only on my computer</option>', '');
rep('</style>', `header a{color:inherit}#gh-form{display:grid;grid-template-columns:2fr 1fr auto;gap:12px;align-items:end;margin-top:24px;max-width:760px}#gh-form label{font-size:14px}#gh-form :is(input,select){display:block;width:100%;margin-top:4px;font-size:16px}#gh-login,#gh-choose{grid-column:1/-1;justify-self:start}#gh-form details{grid-column:1/-1;font-size:15px}#gh-form summary{cursor:pointer;min-height:44px;padding-top:10px}#gh-form details p{max-width:66ch}#gh-form button:disabled{opacity:.6;cursor:wait}#gh-status{min-height:26px;margin:12px 0 0;max-width:66ch}#gh-status.bad{font-weight:650}.figs:empty{display:none}
@media(max-width:600px){#gh-form{grid-template-columns:minmax(0,1fr)}}
</style>`);
rep('<div class="figs" id="figs">', `<form id="gh-form" autocomplete="off"><label>GitHub username<input id="gh-user" autocapitalize="none" spellcheck="false" maxlength="40"></label><label>Month<select id="gh-month"></select></label><button id="gh-go" disabled>Show my month</button>
<button id="gh-login" type="button" hidden>Sign in with GitHub for private repositories</button><a id="gh-choose" hidden>Choose private repositories</a>
<details id="gh-private"><summary>Include private repositories</summary><label>GitHub access token<input id="gh-token" type="password" autocomplete="off" spellcheck="false"></label><p>Create a <a href="https://github.com/settings/personal-access-tokens/new">fine-grained token</a> with read-only access to Contents and Pull requests, for the repositories you want. Give it a short expiry. It goes only from this page to GitHub, is never saved, and is gone when you close or reload the tab.</p></details></form><p id="gh-status" role="status">Public repositories need no account. <a href="../demo/">See a sample page</a> first.</p><noscript><p>This page needs JavaScript.</p></noscript>
<div class="figs" id="figs">`);
rep('</body>', '<script type="module" src="app.js"></script></body>');
fs.writeFileSync(new URL('./index.html', import.meta.url), t);
