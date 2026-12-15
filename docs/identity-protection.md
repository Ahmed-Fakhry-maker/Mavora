# Identity and protection

How the shop notices that an account is no longer valid, limits abuse, and recovers accounts. Firebase holds the credentials; [shared storage](shared-storage.md) holds everything else.

## Checking accounts

- A signed-in session asks Firebase whether its account is still valid when the last answer is more than five minutes old. One request asks; others continue with the previous answer.
- A disabled or deleted account, a changed password or an address that is no longer confirmed ends that session. The cart, wishlist and reviews stay with the account.
- If Firebase cannot answer, the previous answer counts for 30 minutes. After that, account pages and changes pause with a clear message, products stay available, and nobody is signed out. A wrong key, a used-up quota or a Firebase fault are treated as outages, never as a rejected account.
- The check needs Firebase's refresh token. It is stored encrypted with a key made from the session cookie. The database holds only a hash of that cookie, so a copy of the database cannot decrypt the token, and no extra secret is needed.
- "Sign out everywhere" on the account page and a password reset raise `identities.auth_version`, which ends all of the account's sessions at once.

`scripts/session-check.mjs` holds the rules. `tests/account-check.test.mjs` runs them against both stores.

## Limits

| What is counted | Limit | Shared by all servers |
| --- | --- | --- |
| Sign-in and account deletion, per address | 20 in 15 minutes | Yes |
| Sign-in and account deletion, per account | 30 in 15 minutes | Yes |
| Registration, per address | 10 an hour | Yes |
| Reset messages, per address | 10 an hour | Yes |
| Reset messages, per account | 3 an hour | Yes |
| New passwords and confirmations, per address | 20 in 15 minutes | Yes |
| Confirmation messages sent at sign-in, per account | 3 an hour | Yes |
| Other changes, per session | 60 a minute | Yes |
| All requests, per address | 300 a minute | No, per server |

A refused request gets status 429 and a `Retry-After` header. IPv6 addresses count per /64 network. The request limit is per server because sharing it would add a database write to every page view; use Vercel's firewall against larger floods.

The visitor's address comes from `X-Forwarded-For` only in the Vercel build, where the platform replaces that header. Other servers use the connection's own address, because visitors could forge the header there. Behind your own proxy, all visitors would therefore share one address: add the proxy to `scripts/limits.mjs` first.

## Headers

`scripts/headers.mjs` defines the security headers for pages, errors, API replies, redirects and static files on every host. The policy allows no inline styles or scripts. Add a new image host there as well as in `scripts/reactbd.mjs`.

## Email links

Firebase sends the messages. Their links open Firebase's own page, whose **Continue** button leads back to the shop's sign-in page. After a reset there, other sessions end at their next check, within five minutes.

The shop also has its own page for these links, `/account/action/`, which ends sessions at once and changes nothing until its button is pressed, because mail scanners open links too. It is not in use: since 15 December 2026 Firebase refuses the setting that points links there (`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`, in both projects). Others report the same and were referred to Firebase support.

- The reply to a reset request is the same, and as quick, whether or not the account exists. Registration does say when an email address is already used.
- Signing in needs a confirmed email address. Registration sends the link and does not sign in. Signing in with the right password before confirming is refused and sends a new link, so no separate button is needed. The shop stores nothing about an account until its first sign-in; the guest cart waits in the browser's own session.
- Only someone who enters the right password is told that the address is unconfirmed.
- The free Firebase plan allows about 150 reset messages a day for the whole project.
- Codes in links work once. The shop never logs them, but the hosting platform's request log includes page addresses.

## Firebase setup

Use a separate Firebase project for previews, so tests never touch real accounts.

1. Enable **Authentication > Sign-in method > Email/Password**.
2. If the API key is restricted, allow both the **Identity Toolkit API** and the **Token Service API**. Without the second, every account check fails and accounts pause after 30 minutes.
3. Add the shop's domain under **Authentication > Settings > Authorized domains**. Without it, messages are still sent, but without the way back to the shop.
4. Optional, and refused by Firebase at present: open **Authentication > Templates**, edit a template, choose **Customize action URL** and enter `https://<shop domain>/account/action/`.

## Release order

1. Back up: `npm run db:backup`.
2. Migrate production: `npm run db:migrate`. Migration 002 only adds columns. The release before it passed its storage tests on the new schema, so the live site keeps working.
3. Push the branch and test its preview.
4. Merge. Everyone who was signed in signs in once more, with the cart kept, because older sessions have no token to check.

To undo, roll back in Vercel. The added columns do not affect the previous release.
