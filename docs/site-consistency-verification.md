GATE: ERROR — the inherited taste-checker target is outside its configured `dist` root. Its copy, consistency and layout checks did not run. The checker was not rerun; independent browser verification below passed.

# Shared window and search

The header, Browse/search row, category tabs, section links, content container and footer now appear across the site, including support and error pages. Section labels, order and destinations stay consistent. Current-page markers retain context. The existing Manrope, cobalt, light/dark tokens and responsive wrapper are preserved.

Global search reacts to typing and returns all matching models from the 24-item sample catalog, with no result cap. Matching accepts prefixes of a model, brand or brand-plus-model, ignores case and collapses repeated whitespace. It does not match text in the middle of a name. The result list scrolls, supports keyboard navigation and Escape, and links to product details or `/search/` for the full collection view. Search URLs support reloads, filters and sorting. The Node server renders `/search/` results without JavaScript.

Live TechSpecs searches apply the same prefix rule to each provider page. Counts distinguish visible page matches from provider totals; pagination remains available. The global instant results cover the sample catalog, not every TechSpecs configuration. Live searches remain explicit requests. Current account availability and quota were not certified by this regression run; provider success, missing data and quota failures use synthetic fixtures.

Other fixes include home-page brand links, sample detail breadcrumbs, saved shortlist access on live pages, search-button restoration after history navigation, a timeout for laptop specification retrieval, and a server fallback that survives generated files being temporarily absent during a rebuild.

## General testing

- `npm test`: 31 passed, including HTTP search without JavaScript, unsafe input escaping, prefix boundaries, API validation/failures and a deterministic rebuild-crash regression.
- `npm run test:browser`: 11 passed in Microsoft Edge. Includes search, shared navigation, comparison, history, filters, themes, galleries, storage failure, no-JavaScript flows and live specification fixtures.
- The public-route sweep verified internal destinations, loaded images, one main heading, no JavaScript errors and no horizontal page overflow at 320, 390, 768, 1024 and 1440px. Automated axe WCAG A/AA checks passed. Live workspace fixtures additionally cover light/dark themes and quota recovery.
- Desktop and mobile shared-search screenshots were inspected at 1440px and 390px; product and catalog captures were inspected by the browser suite. Captures are under `.impeccable/review/`.
- `npm run build` and `git diff --check` passed.

No new photographs, stand-ins, business claims, contact destinations or assumed product facts were introduced. Existing model imagery and demonstration-price disclosures remain. No unimplemented purchase or contact-submission controls were added. Static hosting needs JavaScript to apply search query filters; server-rendered search needs the Node server.

The Impeccable context engine could not start because its binary was not installed and its cache location was unavailable. Existing PRODUCT.md, DESIGN.md and source styles supplied the design context. The separate taste gate error above is a tooling limitation; no failed browser or unit checks remain.
