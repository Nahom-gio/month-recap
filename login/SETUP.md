# Set up "Sign in with GitHub"

About 15 minutes, once. You need a free Cloudflare account.

## 1. Register the GitHub App

Open https://github.com/settings/apps/new and fill in:

| Field | Value |
|---|---|
| GitHub App name | `month-recap` (any free name) |
| Homepage URL | `https://nahom-gio.github.io/month-recap/` |
| Callback URL | `https://nahom-gio.github.io/month-recap/app/` (exactly, with the last slash) |
| Expire user authorization tokens | on |
| Request user authorization during installation | off |
| Setup URL | `https://nahom-gio.github.io/month-recap/app/` |
| Webhook > Active | off |
| Repository permissions > Contents | Read-only |
| Repository permissions > Pull requests | Read-only |
| Where can this app be installed? | Any account |

Leave everything else as it is (Metadata becomes read-only by itself). Create the app, then copy its **Client ID** and the last part of its public link, `github.com/apps/<this part>`. Neither is secret.

## 2. Put the function on Cloudflare

Create an account at https://dash.cloudflare.com/sign-up. Put the Client ID in `wrangler.toml`, then in this folder run:

```
npx wrangler login
npx wrangler deploy
```

Copy the address it prints, which ends in `.workers.dev`.

## 3. Add the secret

On the GitHub App page choose **Generate a new client secret**. Run this and paste the secret when it asks:

```
npx wrangler secret put CLIENT_SECRET
```

Never put the secret in a file, a chat or a commit. If it leaks, delete it on the GitHub App page and make a new one.

## 4. Turn on the button

Put the Client ID, the app's link name and the `.workers.dev` address in `app/config.js`, then run `npm run build`, commit and push.
