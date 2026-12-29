// Public settings for "Sign in with GitHub". The client secret never goes here: it lives in the sign-in function.
// Leave them empty to hide the button.
export const login = {
  clientId: 'Iv23liayMbjp8sZZAgML', // GitHub App > General > Client ID
  appSlug: 'month-recap', // the last part of https://github.com/apps/<slug>
  exchange: 'https://month-recap-login.nahomrealone.workers.dev', // https://<name>.<account>.workers.dev
};
