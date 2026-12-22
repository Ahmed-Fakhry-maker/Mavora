# Mavora project review and solution plan

Reviewed: 14 December 2026. Baseline: `c658769`. Second review the same day, same baseline: findings re-checked against the source, new defects added, and the plan replaced with detailed phases.

## Second-review summary

The first review's main conclusions stand. What changed:

| Change | Detail |
| --- | --- |
| **New, P1** | **V06** rotated sessions can come back to life; **V07** saved profiles can fill the session store and take the whole shop offline; **N10** production starts without the origin setting that every form needs. |
| **New, P2–P3** | **V08** malformed request targets; **N11** failed saves still change the cart; **N12** Vercel-specific refresh and storage hazards; **N13** unused files in the repository. |
| **Corrected** | **N02** now has a tested fix, a second affected link, and a gap in the scans that hid both. **E02** is not needed at the current catalog size. **E01** has measured page weights and one quick win. **A03** had counted session rotation as sound; V06 is an exception to it. |
| **Order of work** | V06 must be fixed before or together with V02. Removing the global queue first would give the V06 race more ways to happen. |

## Implementation status

| Phase | Status |
| --- | --- |
| 0. Baseline | Finished and live. |
| 1. Session safety and availability | Finished and live: V01, V02, V06, V07, V08, N10, N11. |
| 2. Identity and protection | Live since 15 December 2026: V03, V04, V05, N08, and password reset and email confirmation from E04. Signing in needs a confirmed address. Email links open Firebase's own page, because Firebase refuses the setting for the shop's page. On a Vercel preview, forged address headers did not get around the sign-in limit, and registration with a real Firebase test project sent its message. Still to check: a disabled user, a reset and the exact error codes with a real Firebase project. Automated tests use a stand-in for Firebase. |
| 3. Shared durable storage | Live since 14 December 2026: N01, N06, N12, and account deletion from E04. On the live site, 100 parallel requests with one cookie all kept their session. Registration, signing out and in with the cart kept, and account deletion were tested there by hand. The first backup was made and restored into a local database, but held no accounts yet. `CRON_SECRET` is set; the first scheduled cleanup has not been confirmed yet. |
| 4. Operations and maintainability | Built on the `phase-4` branch, not yet released. N03 visibility is built: request IDs on every response and failed page, JSON log lines without personal data, `/api/health` with database status and catalog age, and 500 instead of 404 for failures on the local server ([operations](operations.md)). Latency counters, session-capacity metrics and alerts are not built; alerts wait for a choice of where they go. D02 is done: `scripts/shop.mjs` keeps request handling, account actions moved to `shop-accounts.mjs`, shopping to `shop-shopping.mjs` and the Route integration to `route-shop.mjs`, with no change in behavior; a test confirms the running shop loads no Route code. N07 supplier limits are built: supplier pages over 1 MB are refused while downloading; products with over-long text, more than 20 sizes, sizes over 30 characters, control characters or prices over 100,000 are left out and logged; more than 5% of such products refuses the whole update and keeps the last good catalog; a cart holds at most 50 different lines. Every size the shop shows now works in the size filter and the cart. N13 is done: the device catalog importers, the TechSpecs client and the live Route check were removed first; its data, images, browser scripts, validator, test and 10.5 MB of old screenshots followed (176 files, 14.1 MB). The built site is byte-for-byte unchanged. `npm run capture` now saves to the ignored `.capture/` folder. The Route integration stays until its removal is decided separately, and `.env.local`, the owner's private file, still holds unused TechSpecs and Route settings. E05 review moderation is built: shoppers can report a review, moderators named in `REVIEW_MODERATORS` hide, keep or restore it at `/account/moderation/`, and every decision is recorded for a year ([moderation](operations.md#review-moderation)); its other half, editing the catalog, is not part of this phase. It needs `npm run db:migrate` before release. |
| 5, 6 | Not started. |

Phase 2 differences from the plan ([identity and protection](identity-protection.md) describes the result):

- V03 proposed keeping the refresh token on the server. It is also encrypted with a key made from the session cookie, so the database alone cannot reveal it and no new secret is needed.
- Limits on reading pages stay per server. Sharing them would add a database write to every page view.
- Pages opened from email links keep the site-wide `same-origin` referrer policy. `no-referrer` makes browsers send no origin with a plain form, which would break password reset without JavaScript.
- Registration still says when an email address is already used; hiding it would also hide why registration failed.

Phase 3 differences from the plan ([shared storage](shared-storage.md) describes the result):

- Row locks made session revision numbers unnecessary.
- V03 suggests "sign out everywhere" by changing the profile version. Reviews and votes used that version as the author ID, so this would have allowed a second review. The database has a permanent identity ID and a separate `auth_version`.
- Shared limit counters were built in Phase 3, but the shop uses them only since Phase 2, which added a trusted client address.
- Backups use a small Node command instead of `pg_dump`, so they need no PostgreSQL tools.

The findings below describe the code at the baseline commit. Differences between the plan and what was built:

- Saves refuse a deleted session, and every change re-reads its session under a lock. Numeric session versions were not added; they are needed only when several servers share storage, so they move to Phase 3.
- Pages opened by new visitors still create a guest session, because their forms need one. Guests can now replace only other guests. Public API reads and `HEAD` requests create none.
- Capacities are 2,000 guests, 2,000 signed-in sessions, 10,000 profiles and 2,000 review records. They are not yet configurable by environment variable.
- The engine declaration is Node 24 or later rather than exactly 24, so newer local versions keep working. CI uses 24.

Tests: `tests/session-safety.test.mjs` holds 12 tests. Ten failed before the fix; the other two guard against lost updates.

## Assessment

Mavora is a capable retail **demo** with useful shopping features, progressive enhancement, defensive server validation and meaningful tests. It needs availability fixes and durable shared state before it can provide dependable public accounts and shopping. Real purchasing remains a separate, unfinished integration.

The most important findings are old sessions surviving sign-in and sign-out, anonymous requests evicting active sessions, stored profiles exhausting shared capacity, authentication blocking unrelated requests, Firebase account revocation not reaching application sessions, and process-local shopping data on serverless deployments. No critical remote-code-execution or direct cross-user data-disclosure vulnerability was established in this review. This is a source and local-test assessment, not a penetration-test certification.

Every finding below has a corrective or preservation plan and an acceptance condition. Priorities describe implementation order, not a formal CVSS score:

- **P1:** resolve before relying on the public account/shopping service.
- **P2:** resolve during stabilization, before a commercial launch.
- **P3:** planned improvement after correctness and reliability.
- **Live gate:** required before accepting real purchases; current demo behavior is intentional.

## Scope and verification

Inspected the active Node server, routing and request parsing, sessions, Firebase adapter, profiles/reviews, catalog normalization/search, browser modules, templates/styles, builds and Vercel handler. Also inspected the dormant Route integration, isolated SQLite checkout foundation, import/maintenance scripts, data/assets, package configuration, tests and project documentation. Legacy modules are identified separately from reachable storefront behavior.

No production deployment, Firebase account administration, hosting controls, secret values, production logs, backups or payment/carrier service was accessed. Review probes used isolated local stores and fake Firebase responses. No real accounts or orders were created. Runtime application code was not changed.

| Verification | Result |
| --- | --- |
| `npm test` | 66 passed; none failed or skipped. |
| `npm run test:vercel` | 1 passed; includes production output generation and local dynamic-page/API/native-form checks. It does not exercise a deployed Vercel instance. |
| `npx playwright test --config tests/discovery.playwright.mjs` | 6 passed, 1 failed: brand-link accessible-name mismatch in the Firebase auth accessibility check. |
| `npx playwright test --config tests/cart-interactions.playwright.mjs` | 5 passed. |
| `npm run test:browser` | All 27 cases emitted results: 23 passed, 4 failed. Three failures reported brand-link name mismatches; one reported dark-theme review-pagination contrast during a theme transition. The runner did not finish shutdown after several minutes and was interrupted; no normal final summary/exit was obtained. |
| `npm audit --json --cache .npm-review-cache` | Successful advisory query: 0 known vulnerabilities; six dependency packages reported, all development tooling. Initial restricted-network attempt failed; the retry succeeded. |
| Local availability/auth probes | Confirmed active-session eviction, global authentication queue blocking, and retained app authentication after fake upstream identity deletion. Also confirmed missing CSP on support pages. |
| Contrast follow-up | The legacy review pager changed from a light background to the dark surface over its 180 ms background transition while foreground text changed immediately. After settling, the scoped axe scan passed. This separates the transient theme/test timing problem from a persistent contrast defect. |
| Tracked-file checks | `.env.local` is ignored and untracked; Vercel packaging excludes it. Narrow private-key/token-pattern scan found no matches in inspected source/test/docs files. Git history and all possible secret formats were not comprehensively scanned. |

Second-review checks:

| Verification | Result |
| --- | --- |
| `npm test`, `npm run test:vercel`, `npm audit` | Reproduced: 66 passed, 1 passed, 0 known vulnerabilities. |
| Isolated discovery and cart browser suites | Reproduced: 6 passed / 1 failed (brand link), and 5 passed. |
| Full browser suite, alone on port 8791 | 23 passed, 4 failed, and **exited normally** in about three minutes. Three failures are the brand link. The fourth differed from the first review: a product-card screenshot timed out waiting for the card to stop moving. It passed 3 of 3 times on its own, so it is intermittent. The review-pager contrast failure did not recur. |
| Discarded run | An earlier full run overlapped with other local work and had extra timeouts. It was stopped and is not used as evidence. |
| Git history | None of the four TechSpecs/Firebase values in `.env.local` appears in any commit. A pattern scan for Google, Stripe and GitHub keys, JWTs and private keys found nothing outside JSON and `public/`, which were not scanned. |
| New local probes | Confirmed V06 (with control runs), V07, V08, N10 and N11. Isolated in-memory servers and fake identity responses only. |
| Page weight at 390 px, uncompressed, before scrolling | Home: 1.29 MB images. Shop: 640 KB images. Product: 110 KB images. Each page adds 117 KB CSS, 165 KB font and 20 KB scripts. |
| Search cost, 100 products | No keyword 1.7 ms; typical typo search 3.6 ms; 20 one-letter words 26.7 ms. |

Execution host: Node `v26.13.1`, npm `12.2.3`; browser suites use Microsoft Edge. Production output declares Node `24.x`, so local passing tests do not establish runtime parity. Local detailed logs/probes are under ignored `test-results/review-*`; this document retains the conclusions.

## Vulnerabilities and security weaknesses

### V01 — Anonymous catalog requests can evict active shopper sessions

**High · P1 · Confirmed locally · Active storefront**

Evidence: `scripts/shop.mjs:382` creates a session for unauthenticated reads, including public product API reads and requests that later return an unknown-endpoint error. `scripts/session.mjs:85` starts eviction at 2,000 map entries. The eviction rule protects legacy `token` sessions and prefixed records, but active Firebase shopper sessions have `shopperKey` rather than `token` and are eligible for eviction. GET requests do not pass through the mutation limiter.

A reduced-capacity probe (`max: 3`) made four cookieless product API requests. All returned 200; an existing shopper session disappeared. The same rule applies at the default capacity. Guests lose their current selections when evicted; authenticated profiles retain their separate record but their browser session stops working.

**Solution:** route and validate public catalog reads before allocating sessions. Allocate shopping sessions only where needed, protect authenticated sessions explicitly, separate guest/session/profile/review capacities, and add admission limits for anonymous traffic. Apply consistent limits to `set()` as well as `create()`; `set()` currently bypasses the advertised entry cap.

**Acceptance:** cookieless catalog reads and unknown endpoints create no session records; traffic exceeding guest capacity cannot evict authenticated sessions; profile/review writes obey documented independent quotas.

**Second-review note:** confirmed. `HEAD` requests also create sessions. Give sessions, profiles and reviews separate stores here, because V06 and V07 have the same root cause: one map and one upsert-style `set()` serve all three.

### V02 — One pending sign-in blocks unrelated storefront reads and writes

**High · P1 · Confirmed locally · Active storefront**

Evidence: `scripts/shoppers.mjs:37` implements one promise queue per handler. Both catalog reads (`scripts/shop.mjs:392`) and mutations (`:408`) use it. Firebase authentication is awaited inside that queue (`:417`), with a ten-second upstream timeout in `scripts/firebase-auth.mjs:61`.

A gated fake authentication call held an unrelated product API read pending until authentication was released. An attacker needs a guest session and its ordinary CSRF token to submit sign-in requests; valid credentials are not needed to make an upstream sign-in attempt. Slow upstream responses or multiple queued attempts can therefore degrade the entire instance.

**Solution:** perform external authentication outside shared state transactions, then recheck session validity and atomically merge/rotate state. Use short locks scoped to the affected session/profile and database transactions for shared records. Keep public catalog reads outside shopping locks. Bound queue length and request duration.

**Acceptance:** delayed authentication for one visitor does not delay another visitor's catalog, cart or profile read; concurrent logins and guest/profile merges still preserve quantities and session rotation.

**Second-review note:** confirmed. Fix V06 first or in the same change. The code detects a changed session by object identity (`scripts/shop.mjs:410`), which cannot work once sessions come from a shared database, so introduce an explicit session version now.

### V03 — Firebase disable/delete/revocation does not invalidate existing Mavora sessions

**High · P1 · Confirmed architectural gap, locally reproduced with a fake identity provider · Active storefront**

Evidence: `scripts/firebase-auth.mjs:143` returns identity fields after sign-in but no revocation/session-check mechanism. `scripts/shoppers.mjs:45` subsequently trusts the stored local profile version and project ID. Local sessions can remain valid for eight hours without another Firebase check. Deleting the identity in the fake Firebase store left `/api/commerce/session` authenticated, with zero further provider calls.

Account disablement, deletion, password-reset revocation or a security response in Firebase therefore cannot promptly terminate the corresponding application session. An independently chosen eight-hour app lifetime is not itself the defect; failure to propagate account revocation is.

**Solution:** retain the trusted UID and authentication time in server session metadata. Implement revocation-aware Firebase server sessions, or a documented equivalent using trusted server-side account/revocation checks and local session-version invalidation. Define an explicit maximum revocation delay and support revoking all sessions for an identity. Keep credentials out of browser storage. Firebase documents [revocable server session cookies](https://firebase.google.com/docs/auth/admin/manage-cookies) and [user-session revocation](https://firebase.google.com/docs/auth/admin/manage-sessions).

**Acceptance:** disabling/deleting a test user or revoking its sessions removes access within the agreed interval; password-reset revocation and logout-all-devices have regression coverage; unrelated users remain signed in.

**Second-review note — recommended approach:** keep the Firebase refresh token in the server session only, and exchange it at most every five minutes. A disabled, deleted or revoked user fails that exchange and is signed out. This needs no service-account key, unlike Firebase session cookies. If Firebase is unreachable, keep the session for at most 30 minutes after the last successful check. The README and privacy page currently say tokens are not retained in shopper records; update both, and encrypt the token wherever sessions are persisted. Confirm the exact refresh error codes against a test Firebase project before release.

### V04 — Rate limiting is process-local and lacks a deployment-aware client identity

**Medium · P1 · Code-confirmed; deployed proxy behavior unverified · Active storefront**

Evidence: `scripts/shop.mjs:261` uses `request.socket.remoteAddress` and an in-memory map, with 40 mutations per minute for all actions combined. Public GET/search traffic is outside that limiter. Multiple instances do not share counters. Behind a reverse proxy, the socket peer may represent the proxy rather than the visitor, causing shared throttling; the actual deployed peer behavior was not inspected.

**Solution:** define a trusted proxy/IP policy for each deployment; never trust arbitrary forwarded headers. Use shared atomic budgets for authentication by client and normalized account identifier, plus separate session mutation and public-read budgets. Add registration/review abuse controls where needed, bounded limiter storage and `Retry-After` responses. Coordinate this with V01 and V02.

**Acceptance:** limits hold across two application instances; two legitimate clients behind the supported proxy are treated as intended; forged forwarding headers cannot bypass limits; repeated sign-in attempts and public-read floods are bounded.

**Second-review note:** confirmed. Two more problems in the same function: every mutation scans the whole limiter map, and once it holds more than 10,000 addresses it rejects everyone, including existing visitors.

### V05 — Security headers differ by route and deployment path

**Low · P2 · Confirmed hardening gap · Active storefront/static output**

Evidence: support pages return before the common security-header block (`scripts/shop.mjs:288` versus `:330`). Local `/privacy/` had no CSP while `/shop/` did. The standalone static server (`scripts/serve.mjs:51`) adds only a content type. The active catalog CSP sets useful script/image/form/frame restrictions, but leaves other resource types without a `default-src` fallback.

No working XSS exploit was established. This reduces defense in depth and makes policy coverage difficult to maintain.

**Solution:** centralize headers across HTML, API errors and support pages, and configure equivalent CDN/static policies. Add a deliberate resource policy after checking styles, fonts, external image hosts and existing inline style attributes. Verify HTTPS/HSTS at the production edge before enabling a policy appropriate to the domain.

**Acceptance:** a route/status matrix covers homepage, product, support, auth, 404 and assets on standalone and Vercel output; expected headers are present and legitimate images/forms/theme behavior still work.

### V06 — A page load during sign-in or sign-out brings the old session back

**Medium · P1 · Confirmed locally with control runs · Active storefront · New in second review**

Evidence: a product-page request reads its session before it enters the shared queue (`scripts/shop.mjs:377`), then saves browsing history to the same session ID inside the queue (`:386`, `scripts/guest-shop.mjs:285`). Unlike mutations (`:410`), reads never check that the session still exists, and `sessions.set()` recreates a deleted ID (`scripts/session.mjs:106`). Sign-in also writes the profile key onto the old session object before rotating it (`scripts/shoppers.mjs:89`).

| Probe | Old cookie afterwards | Control without the page load |
| --- | --- | --- |
| Product page requested while sign-in is pending | Signed in as the user | Not signed in |
| Product page requested while sign-out is queued | Still signed in | Not signed in |

This defeats session rotation and sign-out for the remaining lifetime of that session, up to eight hours. An attacker still needs a copy of the old cookie and the right timing, hence Medium. Slow authentication (V02) makes the window up to ten seconds long, and an ordinary second tab can trigger it.

**Solution:** re-read the session inside the transaction for reads as well as writes. Make session saves update-only, so a deleted ID can never be recreated. Return the identity from `authenticate()` and attach it only to the new session. If the session changed, still render the page but skip the history write.

**Acceptance:** both probes become regression tests and leave the old cookie signed out; a store contract test proves that updating a deleted session fails.

### V07 — Stored profiles can take the whole shop offline

**High · P1 · Confirmed locally at reduced capacity · Active storefront · New in second review**

Evidence: profiles and reviews count toward the same 2,000-entry limit as sessions but are never evicted, and last a year (`scripts/session.mjs:85`, `scripts/shoppers.mjs:12`). When they reach the limit and no evictable session remains, every visitor without a cookie gets a 503, including on the homepage and the public product API. Just before that point, each new visitor evicts another shopper.

Normal growth is enough to cause this on a long-lived server; scripted registrations would cause it sooner, subject to Firebase's own signup limits. With encrypted file storage, a restart does not clear it.

**Solution:** separate capacities as in V01, serve public pages without creating a session, and refuse only the new profile when profile storage is full.

**Acceptance:** with profile storage full, browsing and guest carts still work and registration returns a clear message.

### V08 — Malformed request targets escape error handling

**Low · P2 · Handler rejection confirmed locally; deployed behavior unverified · New in second review**

Evidence: `new URL(request.url, …)` runs before the `try` block (`scripts/shop.mjs:274`). `GET //` makes the handler reject. The standalone server turns this into a 404, but `scripts/vercel-handler.mjs` has no catch. Vercel's edge may normalize such paths first.

**Solution:** parse the target safely and return 400; add a final catch to the Vercel handler that returns a plain 500.

**Acceptance:** `//`, `///` and `http://[` return 400 on both entry points.

## Needed changes

| ID / priority | Finding and evidence | Solution plan | Acceptance condition |
| --- | --- | --- | --- |
| **N01 · P1** | **Shared durable shopping storage is missing.** Default sessions, profiles and reviews are local maps; Vercel initializes one handler per warm instance. README already discloses resets and instance differences. Firebase persists credentials, not this shopping data. | Introduce a repository contract and a shared durable database for profiles, reviews and demo history; use a shared TTL store for sessions and limits. Use transactional uniqueness for one review per identity/product and one helpful vote per voter/review. Migrate the single-host file mode deliberately. | The same cookie and account work across two independent app instances; restart/deploy preserves intended data; concurrent cart/review writes remain consistent. |
| **N02 · P2** | **Automated accessibility checks fail.** Three full-suite checks and the isolated auth check report serious `label-content-name-mismatch` for header/footer `.brand` links. See `src/templates/components.mjs:32`, `:62`, `:67` and `tests/discovery-browser.spec.mjs:70`. The legacy review pager also reported 1.09:1 contrast during theme switching; its settled-state follow-up scan passed. | Review the composed M glyph and separately animated `avora.` lettering against the accessible name; make visible branding and programmatic naming coherent. Verify speech input/screen-reader behavior and distinguish tool limitations before considering exceptions. Synchronize theme foreground/background changes or avoid their mismatched transition; make scans wait for a defined stable visual state. Use consistent axe rules across routes. | Full and isolated suites pass consistently after animations settle and with reduced motion; manual keyboard/name/speech checks pass; review paging remains readable during theme changes. Do not disable rules merely to make tests green. **Second review:** the link's DOM text is `avora.`, so changing `aria-label` to `Mavora` still fails. Replacing `aria-label` with visually hidden `Mavora home` text passed the full scan. The product zoom link fails the same rule (`aria-label` "Enlarge product photo", visible text "Enlarge photo", `src/templates/guest.mjs`); match the two. Four scans request only `wcag2a`, `wcag2aa` and `wcag21aa`, which silently skips this `wcag21a` rule. Use one shared scan helper. |
| **N03 · P2** | **Operational failures have little diagnostic visibility.** Commerce returns a generic 500 without structured server logging (`scripts/shop.mjs:800`); the standalone outer catch reports every error as 404 (`scripts/serve.mjs:55`). | Add request IDs, structured redacted errors, latency/error counters, catalog age/refresh metrics, session-capacity metrics, and readiness checks. Separate missing assets from internal failures and define incident alerts and runbooks. | A simulated store/provider failure produces the correct status and a traceable server event without credentials, session IDs, access grants or personal payloads. |
| **N04 · P1** | **Runtime support and release checks are not enforced.** `package.json` has no engine declaration or CI workflow. README says Node 22.12+, checkout docs require 22.13+, Vercel targets 24.x, and this review ran 26.x. The full browser runner also stalled after emitting all case results; the shutdown cause was not established. | Pin a supported runtime matching production; add engines/toolchain guidance and CI for Node tests, Vercel build, deterministic browser suites and advisory checks. Investigate browser/server teardown and enforce bounded cleanup. Separate deterministic PR tests from live-feed smoke checks. Add lightweight formatting/static checks and gradually typed module contracts. | A clean checkout passes and exits normally on the production runtime; unsupported runtimes fail clearly; accessibility regressions block release. **Second review:** `playwright.config.mjs` uses fixed port 8765 with `reuseExistingServer: true`, so it can silently test another project's server. Use a dedicated port, and never reuse a server in CI. The shutdown hang did not recur in a clean run, so treat it as intermittent. Node documents SQLite's flag removal in [22.13](https://nodejs.org/download/release/v22.23.0/docs/api/sqlite.html). |
| **N05 · P2** | **Documentation describes conflicting product states.** `PRODUCT.md:19` still specifies username/scrypt profiles, while runtime/README use Firebase email authentication. Checkout-plan account milestones also lag current functionality; DESIGN contains historical behavior. | Make README/PRODUCT/config examples agree with reachable behavior. Label archived Route/device material and implemented versus pending checkout milestones. Document supported host modes, data durability and limits together. | A new maintainer can configure auth and storage using one consistent path; no active product requirement implies local username accounts or working live payments. |
| **N06 · P2** | **Storage lifecycle and recovery need production operations.** The encrypted file rewrites the full map per save; expiry cleanup is lazy. The SQLite foundation stores contact data without module-level encryption, uses synchronous calls and has no migration history beyond `user_version=1`. These limits are documented, but not operationalized. | Define per-record retention/deletion, backup retention, encryption/key ownership and rotation, and tested restore/migration procedures. Add scheduled cleanup. Enforce private paths/permissions including symlink resolution. Use the shared database from N01 for serverless or multiple hosts; retain local SQLite only for a deliberate single-host topology. | Restore and key-rotation drills succeed; expired/deleted data follows a written lifecycle; migration rollback is tested; no served directory or alias can expose storage. |
| **N07 · P2** | **Supplier response and collection bounds are incomplete.** Catalog loading bounds time, page count and declared record count, but calls unrestricted `response.json()` and does not bound description/title/size lengths (`scripts/reactbd.mjs:377`, `:243`). New provider sizes can exceed the 30-character query validator limit. Cart distinct-line count has no explicit cap (`scripts/guest-shop.mjs:88`). | Add response-byte and per-field/array limits, consistent size/variant rules, finite monetary bounds and an explicit distinct-cart-line cap. Validate candidates before publishing them; retain the previous complete catalog on failure. | Oversized/malformed supplier fixtures are rejected without replacing the good catalog; every rendered selectable size round-trips through filters/cart; cart resource use stays bounded. |
| **N08 · P2** | **Some UI state and recovery paths are inconsistent.** Support pages force `user = null` in catalog mode (`scripts/shop.mjs:293`), so a signed-in shopper sees a sign-in header there. Enhanced submissions have no explicit fetch timeout (`src/scripts/commerce-api.js:53`) and can remain globally pending while a request stalls. | Reuse one authenticated navigation context for all pages. Add bounded client request handling with a clear uncertain-outcome/reload path; preserve the existing protection against automatic mutation replay. | Sign-in/cart navigation is consistent on shop, account and support routes. A stalled submission eventually explains recovery; it never silently retries a potentially committed mutation. |
| **N09 · Live gate** | **Real checkout, payment and delivery tracking are incomplete.** The active handler calls `demo-checkout`; SQLite/service modules are isolated. No live controller, payment state machine/webhooks, durable guest grants, reservation-expiry worker, staff fulfillment or carrier integration is wired. See `docs/checkout-foundation.md`. | Continue the existing checkout plan against commercial adapters: shared durable orders/access, authoritative quotes, transactional reservations, hosted payment with signed idempotent callbacks, reconciliation/outbox jobs, staff fulfillment and authorized tracking. Decide market/currency/tax/inventory/payment/shipping before activating it. | Sandbox purchase, duplicate callbacks, late payment, reservation expiry, restart, email failure, cross-user denial and staff authorization all pass before real purchase enablement. The demo remains explicitly labeled until then. |
| **N10 · P1 · New** | **Production starts with a configuration that rejects every form.** Without `APP_ORIGIN`, the expected origin falls back to `http://127.0.0.1:<port>` (`scripts/shop.mjs:368`), so on an HTTPS host sign-in, cart and wishlist all return 403. `npm start` gives no warning. On Vercel previews only `VERCEL_URL` is accepted, so branch-alias URLs should fail the same way (read from code, not tested on Vercel). Locally, `http://localhost:8765` fails while `127.0.0.1` works. | Refuse to start in production without `APP_ORIGIN`. Accept a short explicit list: the configured origin, Vercel's deployment and branch URLs on previews, and both loopback names in development. Never derive it from the `Host` header. | Missing origin stops startup with a clear message; forms work on every listed origin; any other origin still gets 403. |
| **N11 · P2 · New** | **A failed save still changes the cart.** Handlers edit live in-memory objects and then save. With a failing store, adding to cart returned 500 but the item was in the cart afterwards. A failed history write also makes product pages return 500. | Edit a copy and publish it only after the save succeeds. Treat browsing history as optional and never fail a page over it. | With an injected store failure, a rejected change leaves the cart unchanged and product pages still load. |
| **N12 · P2 · New** | **Two Vercel-specific hazards (read from code, not tested there).** The catalog refresh runs after the response without being registered (`scripts/reactbd.mjs:426`), so a suspended function may never finish it and could stay on the bundled snapshot. If `COMMERCE_SESSION_FILE` is set there, the handler skips the config check but the store still tries to write the file. | Register the refresh with the platform's `waitUntil`, or refresh on a schedule into shared storage. Reject file storage on Vercel at startup. | A deployed function reports a recent catalog age; file storage on Vercel fails with a clear message. |
| **N13 · P3 · New** | **Unused files make the project harder to maintain.** No build output uses the laptop/phone images (3.2 MB), several data files, `src/scripts/{api,search,pagination}.js` or the import/expand scripts; some are referenced only by tests. `docs/verification` holds 10.5 MB of screenshots. `.env.local` still has TechSpecs and Route settings that the running shop does not use. | Remove the retired device catalog together with its tests in one reviewable commit. Keep the Route integration until its removal is decided separately. Do not rewrite git history. | Build, tests and deployment pass after removal, and active documentation has no dead references. |

N02 is an observed automated failure, not a claim that every page fails accessibility or that a complete manual accessibility audit has been performed. The relevant [Deque rule](https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch?application=RuleDescription) explains why matching visible labels and accessible names matters for speech input.

## Available enhancements

These are opportunities, not established security defects. Effort should follow the required fixes.

| ID / priority | Enhancement and current limitation | Implementation plan | Success check |
| --- | --- | --- | --- |
| **E01 · P3** | **Reduce page asset cost (measured above; quick win available).** The home-and-garden cover, `walmartproducts-109.webp`, is 1.0 MB, most of the homepage's 1.29 MB of images; resizing it is the best first step. All pages link three unminified stylesheets totaling 117,222 source bytes; the font directory is about 169 KB. Catalog assets total about 6.77 MB across 72 files; this is the entire catalog asset set, not one page's transfer size. | Measure representative mobile pages first. Remove obsolete CSS, minify/fingerprint assets, use WOFF2 where appropriate, generate responsive product images and configure compression/immutable caching for versioned assets. Preserve `no-store` for personal responses. | Record before/after transfer size, LCP/CLS and cache behavior on a reproducible profile; no visual, theme or no-JavaScript regressions. |
| **E02 · P3** | **Make search scale predictably. Deferred by the second review:** searches take 2–4 ms at 100 products and 27 ms in a contrived worst case; revisit near 1,000 products. One small fix now: a punctuation-only search such as `!!!` returns all 100 products instead of none. Fuzzy matching scans product tokens, facets repeatedly scan products, and suggestions call the full listing/facet pipeline (`scripts/reactbd.mjs:289` onward). | Benchmark realistic catalog sizes; precompute title tokens and facet indexes, create a lean suggestion path, cache bounded public queries by catalog version, and add a dedicated search service only when measurements justify it. | A documented latency/memory budget holds at the planned inventory size; existing typo relevance and contextual facet tests still pass. |
| **E03 · P3** | **Improve indexing and link previews.** Layout has no canonical URL, uses a fixed `og:title`, and emits relative social image paths (`src/templates/components.mjs:57`). Build emits no sitemap/robots policy. | Generate canonical absolute URLs and product-specific social metadata, publish sitemap/robots rules, and add accurate product/breadcrumb structured data when the commercial catalog is authoritative. Exclude private pages and avoid implying demo amounts are real offers. | Metadata fixtures validate canonical/filter behavior and absolute social assets; private routes are excluded; structured data matches visible, verified facts. |
| **E04 · P2** | **Complete the account lifecycle.** Password recovery is absent; application-level email verification and self-service account/data deletion are not implemented. Registration explicitly reports existing email addresses. | Add Firebase-backed reset and verification flows, generic account-discovery responses where appropriate, fresh-auth checks for sensitive actions, logout-all-devices and account/data deletion coordinated with N06 and V03. | Expired/reused reset links fail; reset revokes app access as designed; deletion handles Firebase and local records; flows work with native forms. |
| **E05 · P2** | **Add review moderation and catalog editing workflows.** Reviews have ownership and size limits, but no moderation/reporting queue; catalog corrections and photo choices are embedded in code. | Add report/review moderation with staff roles and an audit trail. Introduce editable catalog provenance/photo approvals and variant mappings without exposing administrative writes to shoppers. | Staff-only actions are authorized and audited; abusive content can be handled without editing server files; catalog provenance survives updates. |
| **E06 · P3** | **Extend customer usability and market support.** The product is English-only, uses a configurable display currency without conversion, and lacks restock/transactional notification workflows. | After choosing a launch market, add locale-aware content, explicit currency semantics and destination-specific forms. Add opt-in notifications through a durable delivery queue with retry/deduplication. Evaluate additions using customer feedback and privacy-conscious funnel measurements. | Locale, money and address fixtures match the supported market; notifications send once per intended event and respect preferences; guest shopping remains usable. |

## Advantages and how to preserve them

Advantages require preservation plans rather than bug fixes.

| ID | Advantage and evidence | Preservation / development plan | Acceptance |
| --- | --- | --- | --- |
| **A01** | **Small runtime dependency surface.** Runtime uses Node built-ins and native browser modules; package dependencies are development tools. Advisory query returned no known issues. | Keep runtime additions purposeful, review new trust boundaries and automate dependency audits under N04. | Production artifacts contain only needed code and no credentials; dependency growth has a documented reason. |
| **A02** | **Progressive enhancement.** Server-rendered pages and native forms cover browsing, account and cart flows; JS adds inline cart updates and suggestions. Verified by passing native-form tests. | Keep server actions canonical when implementing shared storage and live checkout. | Key flows continue to pass with JavaScript disabled. |
| **A03** | **Useful security foundations.** Random opaque HttpOnly/SameSite cookies, production Secure cookies, auth rotation, timing-safe CSRF checks, origin checks, 16 KB request-body limit, field allowlists and escaped public text. | Authentication rotation has the V06 exception. Preserve these invariants through V01–V08; test both native and JSON requests, ownership and failure paths. | Existing isolation/CSRF/escaping tests stay green and new shared-store paths receive equivalent coverage. |
| **A04** | **Resilient catalog handling.** Bundled snapshot, last-complete-catalog fallback, bounded refresh timeout, coalesced refresh and provider namespaced IDs. | Add N07 bounds and freshness visibility without replacing a good catalog with partial data. | Outage/partial-feed tests continue to serve a complete catalog and expose its age operationally. |
| **A05** | **Broad discovery and shopping features.** Typo search, contextual facets, comparison, finder, wishlist, history, size-aware carts and single-use undo are implemented. | Improve measured performance under E02 and use customer evidence to prioritize additional features. | Existing search relevance, quantity/size and undo-replay tests pass after refactoring. |
| **A06** | **Shared design and access patterns.** Semantic light/dark tokens, local font, keyboard focus, reduced-motion support and responsive layouts are present. | Fix N02, unify rule coverage and preserve mobile/manual accessibility checks during asset cleanup. | Representative 320–1440 px pages, both themes, reduced motion and keyboard workflows remain usable. |
| **A07** | **Meaningful automated tests and a sound order foundation.** Tests exercise ownership, uncertain outcomes, restart persistence, idempotency and competing reservations; SQLite uses prepared statements and transactions. | Make tests release gates under N04 and extend cross-instance, revocation, operational and live-checkout coverage. | New tests reproduce V01–V04 before fixes and pass afterward; commerce foundations retain their transactional guarantees. |

## Disadvantages and their resolution

| ID | Disadvantage / trade-off | Resolution plan and completion condition |
| --- | --- | --- |
| **D01** | **Deployment topology affects correctness.** In-memory state resets or diverges; encrypted file mode requires one persistent process. | N01 + N06: shared repositories, transactional writes, tested restore and two-instance tests. Treat local file mode as a supported constrained option only. |
| **D02** | **Custom infrastructure requires maintenance.** One approximately 856 nonblank-line router mixes active and legacy branches; raw template strings and a layered CSS cascade increase change risk. | After behavior is covered, split routing/middleware/controllers/services/repositories, move dormant Route/device code behind clear boundaries, and add JSDoc/type checking and consistent formatting under N04. Completion: active runtime imports and contracts are documented and independently testable. Avoid a wholesale framework rewrite without evidence of need. |
| **D03** | **Demo data cannot establish commercial accuracy.** Sample prices have no provider currency authority; some imagery is illustrative; stock and attributes may be unknown. | N07 + N09 + E05: obtain owned/verified sellable variants, prices, inventory and approved imagery; preserve provenance and missing-data disclosures. Completion: every sellable SKU has an approved commercial source and accurate photo/price/currency/stock semantics. |
| **D04** | **External services remain availability dependencies.** Firebase is required for accounts; live feeds and some new image URLs depend on third parties. | V02 + N03 + N07 + A04: isolate timeouts, expose health/freshness and maintain bounded fallbacks; serve approved local photos when appropriate. Completion: injected provider outages do not stall unrelated browsing or corrupt data. |
| **D05** | **Production operations and customer lifecycle are incomplete.** No repository CI workflow, limited diagnosis/recovery, no password recovery or account deletion workflow. | N03 + N04 + N06 + E04: release gates, monitoring/runbooks, retention/restore and complete identity lifecycle. Completion: a staging incident and account-recovery/deletion drill succeed. |
| **D06** | **A polished demo still lacks a commercial business workflow.** Payments, fulfillment, staff access, tracking and customer notifications are not connected. | N09 + E05 + E06: complete the existing phased checkout plan with commercial adapters and sandbox acceptance. Completion: end-to-end order, payment, shipment and authorized customer tracking work through restart/failure cases before launch. |

## Implementation phases

Effort: **S** = 0.5–2 days, **M** = 3–5 days, **L** = 1–2 weeks, **XL** = several milestones that depend on business decisions. These are planning estimates for one experienced developer.

| Phase | Outcome | Covers | Effort | Needs from the owner |
| --- | --- | --- | --- | --- |
| **0. Baseline** | Tests are trustworthy and run automatically | N02, N04, N05 | S–M | Nothing |
| **1. Session safety and availability** | Old sessions die; one visitor cannot block or evict another | V01, V02, V06, V07, V08, N10, N11 | M–L | Nothing |
| **2. Identity and protection** | Revoked accounts lose access; limits and headers are consistent | V03, V05, V04 (single server), N08, E04 (recovery) | M–L | A test Firebase project |
| **3. Shared durable storage** | Shopping survives restarts and works across instances | N01, N06, N12, V04 (shared), E04 (deletion) | L | Database choice and account |
| **4. Operations and maintainability** | Failures are visible; bad supplier data is contained | N03, N07, N13, E05, D02 | L | Who moderates and receives alerts |
| **5. Measured experience** | Lighter pages and better link previews | E01, E03, E02 and E06 if justified | M | Final domain |
| **6. Real commerce (optional)** | Real orders, payment and tracking | N09, D03, D06 | XL | Market, payment, stock and shipping decisions |

Every phase follows the same rules: write the failing test first, keep native forms working, keep each item in its own commit, and finish with all suites green. Phases 0 and 1 change no stored data and can be rolled back by reverting.

### Phase 0 — Baseline

1. **Accessible names (N02).** In `src/templates/components.mjs`, replace the brand link's `aria-label` with visually hidden text in the header and footer. Match the zoom link's name to its visible text in `src/templates/guest.mjs`.
2. **One scan helper (N02).** Add `tests/helpers/axe.mjs` with the full rule set and reduced motion, and use it in all browser specs. Fix the review pager's color transition during theme changes.
3. **Reliable browser runs (N04).** Use a dedicated port, stop reusing existing servers in CI, and bound server shutdown. Turn off motion in screenshot and scan tests, which fixes the two intermittent failures at their source. If the shutdown hang recurs, capture the surviving process.
4. **Runtime and CI (N04).** Declare Node 24 in `package.json` and a version file. Add `.github/workflows/ci.yml` for unit tests, the Vercel build test, browser suites and the audit. Keep the live-feed check out of pull requests.
5. **Documentation (N05).** Correct the username/scrypt text in `PRODUCT.md`, align the Node version everywhere, and mark Route documents as historical.

**Done when:** a clean checkout passes every suite on Node 24 three times in a row and exits by itself, and CI blocks a deliberately broken accessible name.

### Phase 1 — Session safety and availability

Do these in order; steps 1–2 must land before step 4.

1. **Regression tests.** Turn the V01, V02, V06, V07, V08, N10 and N11 probes into tests in a new `tests/session-safety.test.mjs`, and confirm each one fails.
2. **Session lifecycle (V06).** In `scripts/session.mjs`, split the store into `create`, `get`, `update` (fails if the ID is gone), `rotate` and `delete`, with a version on each session. In `scripts/shoppers.mjs`, return the identity instead of editing the old session. Re-read the session inside every transaction.
3. **Separate capacity (V01, V07).** Give guests, signed-in sessions, profiles and reviews their own limits. Only guests can be evicted. Serve public API reads and unknown endpoints before any session is created.
4. **Scoped locking (V02).** Call Firebase outside any lock, then re-check the session and merge under a short lock. Lock per session, profile or product instead of globally, always in that order, and bound the waiting queue.
5. **Safe saves (N11).** Edit a copy, save it, then publish it. Make history writes best-effort.
6. **Startup and input checks (V08, N10).** Require `APP_ORIGIN` in production, accept the explicit origin list, return 400 for malformed targets, and add the Vercel handler's final catch.

**Done when:** all new tests pass; a ten-second sign-in does not delay another visitor; 5,000 anonymous requests sign nobody out; existing cart, merge and review tests are unchanged.

**Main risk:** lost updates after removing the global queue. Mitigation: concurrent cart, login-merge, review and vote tests before the queue is removed.

### Phase 2 — Identity and protection

1. **Revocation (V03).** Add the five-minute Firebase re-check described in V03, with sign-out on rejection and a 30-minute outage limit. Add "sign out everywhere" by changing the profile version.
2. **Account recovery (E04).** Add password reset through Firebase email with the same response whether or not the account exists, plus email verification. A completed reset ends existing sessions.
3. **Limits (V04).** Separate budgets for sign-in by address and by account, for other changes, and for public reads. Trust proxy headers only for a named deployment mode. Bound the map without rejecting everyone, and send `Retry-After`.
4. **Headers (V05).** Build one header module used by the shop, support pages, errors, the static server and the Vercel config. Add `default-src 'self'` after checking inline styles and image hosts.
5. **Interface consistency (N08).** Show the signed-in header on support pages. Add a 20-second form timeout that tells the shopper to reload and never resubmits.

**Done when:** a disabled test user loses access within five minutes while others stay signed in; a route-by-status header test passes on both outputs; reset works without JavaScript.

### Phase 3 — Shared durable storage

**Recommended:** one managed PostgreSQL database for profiles, reviews, sessions and limits. It provides the transactions and uniqueness rules needed here and can later hold real orders, so a separate cache is unnecessary at this scale. It adds one runtime dependency and a hosting account.

1. **Repository contract (N01).** Define the operations from Phase 1 as an interface with a shared test suite. Run it against memory and PostgreSQL.
2. **Schema.** Versioned migrations for identities, sessions, carts, saved items, reviews, votes, demo orders and limits. Enforce one review per person and product, and one vote per person and review. Store session IDs only as hashes.
3. **Shared limits and locks (V04).** Move counters and per-record locking into database transactions.
4. **Vercel behavior (N12).** Complete catalog refreshes reliably and reject file storage there.
5. **Lifecycle (N06, E04).** Scheduled expiry cleanup, account and data deletion, a one-time import from the encrypted file, backups, and a written restore procedure.

**Done when:** the same cookie works on two instances; a restart loses nothing; concurrent writes stay correct; a restore drill succeeds; deleting an account removes its Firebase and local data.

### Phase 4 — Operations and maintainability

1. **Visibility (N03).** Request IDs, structured logs without personal data, a health endpoint with catalog age, and real 500 responses instead of 404 for internal errors.
2. **Supplier limits (N07).** Cap response size, text lengths, sizes per product and cart lines. A probe accepted a 2 MB product title, and a 50-character size was accepted by the catalog but rejected by its filter.
3. **Review moderation (E05).** Reporting, a hidden state, and an audited staff action.
4. **Router split (D02).** Separate `scripts/shop.mjs` into request handling, active controllers and the dormant Route integration, moving code without changing behavior.
5. **Cleanup (N13).** Remove the retired device catalog, its tests and old screenshots.

**Done when:** simulated database and supplier failures are traceable by request ID, the last good catalog stays in use, and the active shop no longer imports Route code.

### Phase 5 — Measured experience

1. **Images and caching (E01).** Resize the 1.0 MB cover first, then generate responsive sizes. Convert the font to WOFF2, merge and minify CSS, and cache fingerprinted assets long-term.
2. **Link previews and indexing (E03).** Canonical URLs, product-specific titles and absolute preview images, plus sitemap and robots rules. Do not publish demo prices as real offers.
3. **Search (E02).** Fix punctuation-only searches. Optimize further only near 1,000 products.
4. **Markets and notifications (E06).** Only once a launch market is chosen.

**Done when:** homepage images are under 400 KB at 390 px, layout shift does not increase, and both themes and no-JavaScript pages look unchanged.

### Phase 6 — Real commerce (optional)

Follow the [checkout and tracking plan](checkout-order-tracking-plan.md), starting from the [existing foundation](checkout-foundation.md) and moving its SQLite tables to the Phase 3 database. It depends on Phases 1–4. Nothing here is needed to keep running an honest demo.

**Done when:** the N09 sandbox scenarios pass, including duplicate callbacks, late payment, expired reservations and unauthorized staff access.

### Required regression scenarios

1. Public catalog/invalid-route read floods do not allocate excessive sessions or sign out shoppers (V01, V04).
2. Slow or failed authentication does not stall another visitor; competing profile/cart changes preserve state (V02, N01).
3. Disabled/deleted/reset/revoked identities lose application access within the agreed interval (V03, E04).
4. A cookie/profile works across two instances and survives the intended restart/deploy cycle (N01, N06).
5. Oversized upstream payloads and invalid size data preserve the previous valid catalog (N07).
6. Stalled enhanced submissions explain uncertain outcomes without retrying mutations; native forms remain usable (N08, A02).
7. Supported routes and error paths have consistent headers; brand links pass manual and automated access checks (V05, N02).
8. Restores, retention cleanup, schema migration and incident tracing work without leaking sensitive fields (N03, N06).
9. A page load that overlaps sign-in or sign-out never revives the old session (V06).
10. Full profile storage, a failed save or a malformed request does not take browsing down (V07, V08, N11).
11. Production refuses to start without its origin, and forms work on every accepted origin (N10).
12. Before live checkout: duplicate submissions/webhooks, expired reservations, late payments, worker/email failure, cross-user access and unauthorized staff actions are handled correctly (N09).

## Review limits

The dependency result describes known npm advisories at review time, not absence of application vulnerabilities. Production Firebase policies, email verification settings, quotas, reverse-proxy trust, actual Vercel scaling behavior, edge TLS/headers, operational access controls and asset rights remain unverified. V04/V05 deployment validation and N09 commercial decisions explicitly cover the relevant follow-up work.

The local probes used small stores and controlled providers to prove behavior safely. They are not a production load test. No numerical throughput or commercial performance claim is made. The existing [checkout foundation](checkout-foundation.md) and [checkout/tracking plan](checkout-order-tracking-plan.md) remain the detailed references for live-commerce integration.
