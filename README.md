# month-recap

A private monthly report of your git commits, made on your own computer.

It searches your folders for git repositories, finds your commits on every branch, and writes one web page with:

- totals: commits, merged, not merged, active days
- a chart of commits per day
- commits by repository and by theme
- a searchable list of every commit
- a short text you can copy into a report

**[See the demo](https://nahom-gio.github.io/month-recap/demo/)** with made-up data.

## Use it

You need [Node.js](https://nodejs.org) 20 or later and [Git](https://git-scm.com). There is nothing else to install.

```
git clone https://github.com/Nahom-gio/month-recap.git
cd month-recap
node cli.js --open path/to/your/projects
```

More examples:

```
node cli.js --last 3 --open ~/code
node cli.js --month 2026-10 --author me@work.com --author me@home.com ~/code
node cli.js --branch shop=develop ~/code
```

`node cli.js --help` lists every option.

## Privacy

- Nothing is uploaded, and the page makes no network requests.
- Repositories are only read. It never fetches, commits or changes anything.
- The page contains your commit messages. Check that you may share them before you send it to anyone.

## How it counts

- A commit belongs to the day it was written. Merge commits and stashes are left out.
- "Merged" means it is on the remote's default branch, in your local copy. Run `git fetch` first, and use `--branch` if your team merges somewhere else, such as `develop`.
- A rebased or cherry-picked commit counts once.
- After a squash merge, the original commits still show as not merged while their branch exists, next to the squashed commit.
- Themes come from commit messages such as `fix(search): ...`.

## Settings

Put a `month-recap.json` in the folder you run it from:

```json
{
  "folders": ["C:/code", "/home/me/code"],
  "authors": ["me@work.com", "me@home.com"],
  "branches": { "shop": "develop" },
  "names": { "shop": "Online shop" }
}
```

## Develop

`npm test` runs the tests. `npm run demo` rebuilds the demo page.

MIT license.
