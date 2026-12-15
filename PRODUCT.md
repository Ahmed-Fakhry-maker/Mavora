# Mavora

Mavora is an English-language retail demo store for clothing, electronics, home goods, outdoor gear and personal care. The active catalog combines the ReactBD products, Amazon and Walmart sample feeds. README.md describes current runtime settings and API routes. Older Route implementation documents are historical; Route is available only to explicitly injected test clients.

## Shopping and discovery

The main shopper path is home → Shop → filters → product detail → cart → demo checkout. Native server-rendered links and forms remain usable without JavaScript. The shared navigation keeps Shop, About Mavora, Help & contact, wishlist, cart and shopper profile accessible on phones.

Search supports product, brand, type and category matching, normalized spelling, small typos and product/category suggestions. Featured search results prioritize title relevance. Shop filters include category, brand, selling-price range, size, minimum provider rating and known stock. Contextual facet counts and removable filter chips explain selections. Filter submissions reset pagination; pages contain 12 products by default.

Product cards and details identify illustrative and category photography. Details include zoom, additional approved images when supplied, structured source attributes, description and supplier sizes. Never invent measurements, technical specifications, delivery terms or verified availability.

Retail comparison at /shop/compare/ holds up to three active catalog products. It displays available prices, sizes, brands, ratings, stock, type and descriptions; missing values are explicit. /shop/finder/ matches a department, intended use, budget and priority with the same validated catalog queries. /shop/recent/ shows up to ten recently viewed items and provides a clear-history action.

## Guest shopping and profiles

Guests can save up to 100 wishlist items, choose sizes, edit quantities and place demo orders. Cart totals, stock and selected sizes are validated on the server. Inline cart updates retain focus and expose status feedback. Removal undo is limited to one minute, bound to the removal, and revalidates stock and sizes. Keep native form fallback.

Guest sessions last eight hours. Optional profiles at /account/ use Firebase Authentication with an email address, display name and password; Firebase enforces the password policy and stores the credentials. Mavora identifies a profile by its Firebase user ID and never stores the password. Without Firebase configuration, sign-in reports that it is unavailable and guest shopping continues. Registration sends a confirmation link and does not sign in; signing in needs a confirmed email address, and an attempt without one sends a new link. Signing in rotates the session identifier and CSRF token. Sign-in merges guest favorites and missing cart selections without duplicating matching quantities; existing profile selections take precedence. Profiles sync shopping, comparisons, history and the last ten demo orders across devices. Sign-out starts an empty guest session. Signed-in accounts are confirmed with Firebase about every five minutes; a disabled or deleted account, or a changed password, ends the session and keeps the cart. Shoppers can sign out of every browser at once. A forgotten password is reset through an emailed link, with the same reply whether or not the account exists.

Profiles and reviews use PostgreSQL when DATABASE_URL is set, which Vercel requires. Otherwise they remain in memory, or in an encrypted file configured by COMMERCE_SESSION_FILE and COMMERCE_SESSION_SECRET for one server process with a private persistent volume. Products stay available when the database is not. Shoppers can delete their account and all its data from the profile page after confirming their password. The profile page states whether restart persistence is configured. Do not store credentials or private shopping data in static assets or browser storage.

## Shopper reviews

Signed-in shoppers can publish one review per product, edit/delete their own review and toggle a helpful vote on another shopper’s review. Review text is 10–2,000 characters and ratings are integers from one to five. Escape all public content. Display names and review text are public. Keep Mavora averages and rating breakdowns separate from imported provider ratings; never imply verified purchases. The page shows the latest 20 reviews, with a demo limit of 500 per product. Profiles and review records expire after one year since their last save.

## Identity and boundaries

Preserve Manrope, Mavora blue, shared content edges, rounded controls and light/dark tokens. Reuse existing templates and CSS tokens. Check 320px and wider layouts, contrast, keyboard focus, no-JavaScript behavior, empty states and session isolation.

Checkout is a demo: no payment, shipping, fulfillment or external writes. USD is a configured display convention for sample amounts, without currency conversion. Product data and images are supplied by the sample feeds; retain provenance and clear photo labels. Archived device records and former Route IDs must not enter the active retail catalog or retail comparison. Legacy device pages are not published by the current build.
