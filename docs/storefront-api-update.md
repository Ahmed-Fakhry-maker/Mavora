# Route storefront update

> **Historical.** This describes the earlier Route integration, which the running shop does not use. See the [README](../README.md) for current behavior.

The main website now uses Route products and categories. Homepage, Browse navigation, category headings, product breadcrumbs, About and Help reflect the retail catalog. Older device tools remain in the footer archive.

## Verification

- Build succeeded; 44 unit and HTTP tests passed.
- All 18 browser scenarios passed across the full run and targeted reruns after updating archive expectations and waiting for settled layout.
- Retail navigation works with and without JavaScript. Categories, pagination, empty states and product breadcrumbs use native links and forms.
- Public-page and retail accessibility scans passed. Responsive checks cover 320, 390, 768, 1024 and 1440 pixels.
- Live read-only checks verified 10 categories, 12 products on Browse, Electronics filtering and an empty Mobiles category.

## Visual audit

GATE: FAIL 38 (initial audit, round 1 of 3). The design-taste checker ran against the live local storefront. Its full-screen product-marketing rules conflict with the existing retail grid, shared layout and repeated category imagery. The functional and WCAG checks above are separate. This audit is not a passing design gate.

The final edit addresses the initial first-screen fact, heading-level sizing and hero text contrast findings: the hero names the retail categories and their current count, product cards beneath a section heading use h3, and hero body text uses the ink token. The full design gate was not rerun after those edits.

Preserved identity: Manrope, blue accent, light/dark tokens, shared margins and existing controls. Voice: brief, practical retail copy. Imagery: actual Route category and product photos; no generated assets, stock stand-ins or fabricated inventory. No contact destination or canonical domain was assumed. Performance benchmark not run.

### Initial checker findings

- **card-layout** — 6 of 6 cards drawn one way (one panel, ground, placement and fragment): copies of one card Target: `div.site-content > section.store-section.store-products > div.wrap > div.shop-grid "DeFacto Woman Shawl 149 · currency uncon"`.
- **cta** — the last section before the footer ends with no button Target: `main#main > div.site-content > section.store-section.store-products "Take a closer look."`.
- **copy-fact** — the first screen holds no number, price, date, place, platform or genre Target: `section.store-hero > div.wrap.store-hero-grid > div.store-hero-copy > h1 "A good find. For every day."`.
- **copy-headings** — "Where would you like to start?" names no product, part, place or section (8 headings like it; at most one brand line per page) (and 7 more like it: "Take a closer look.", "Woman Shawl", "Woman Shawl", "Woman Shawl", ...) Target: `section#categories > div.section-heading > div > h2 "Where would you like to start?"`.
- **heading-scale** — h2 headings in 2 sizes, 20px ("Woman Shawl") to 38px (x1.90) Target: `section#categories > div.section-heading > div > h2 "Where would you like to start?"`.
- **text-contrast** — body text in #596371 on #ffffff reads 6.09:1 (needs 7:1) Target: `section.store-hero > div.wrap.store-hero-grid > div.store-hero-copy > p "Something to wear. Something for home. A"`.
- **photo-repeat** — the photograph 1681511818071.jpeg is shown 2 times on the page: a picture the visitor has already seen Target: `div.category-grid > a.category-tile:nth-of-type(3) > div.category-image > img "1681511818071.jpeg"`.
- **photo-repeat** — the photograph 1681511121316.png is shown 2 times on the page: a picture the visitor has already seen Target: `div.category-grid > a.category-tile:nth-of-type(10) > div.category-image > img "1681511121316.png"`.
- **photo-repeat** — the photograph 1681511392672.png is shown 2 times on the page: a picture the visitor has already seen Target: `div.category-grid > a.category-tile:nth-of-type(6) > div.category-image > img "1681511392672.png"`.
- **product-shown** — the hero's product is drawn 333 x 504px, 26% of the 1280px content width at 1440px (its img is 333px wide): a product page shows the product at 80% of the content width or more (under 60% FAILs) Target: `div.wrap.store-hero-grid > div.store-hero-edit > a.store-hero-category.store-hero-category-0 > img "img: 1681511818071.jpeg"`.
- **motion-layer** — the page marks <html data-motion> but motion.css is not loaded: buttons, links, cards and photos answer nothing on hover Target: `html[data-motion]`.
- **section-tile** — the section is 785px tall (0.87 screens at 1440x900), shorter than the screen: its tile (the screen from its top) shows 785px of it and 115px of the next section, its heading "Take a closer look." on screen Target: `section#categories "Where would you like to start?"`.
- **moment-none** — a product page (--type) deals no moment: every kind carries one, two on a long page (moments.md) Target: `(the page)`.
- **hero-screen** — the hero ends at 2984px on a 900px screen, 2084px below the fold: it ends at the fold, 1px either way (SR-1) Target: `main#main > div.site-content "A good find.For every day.Something to w"`.
- **section-height** — the section is 450px tall (0.5 screens), 450px short of one screen (900px): every section after the hero is one screen or two, 2px either way (SR-2) Target: `footer.site-footer "Mavora.A good find.For every day.MavoraB"`.
- **section-height** — the section starts at 81px, 81px below the screen grid (0 x 900px): sections start on whole screens (SR-2) Target: `main#main > div.site-content "A good find.For every day.Something to w"`.
- **one-section** — the screen at scroll 2534px (the top of section 2) shows 450px of section 2 and the heading of section 2 whole and the content of 2 sections, over 24px each beside section 1: a screen shows one section (another may peek 8px, 24px WARN) (SR-4) Target: `div.footer-top > div.footer-links > nav.footer-primary > h2 "Mavora"`.
- **one-section** — a <div> sits directly in <main>: every part of <main> is a <section> (SR-4) Target: `main#main > div.site-content "A good find.For every day.Something to w"`.
- **one-heading** — the hero holds an h2 (8): its heading is the h1, and an h2 opens the next section (SR-5) Target: `section#categories > div.section-heading > div > h2 "Where would you like to start?"`.
- **one-heading** — the section holds 2 h2 headings: one per section, first in its .wrap (SR-5) Target: `div.footer-top > div.footer-links > div > h2 "Shopping"`.
- **one-heading** — headings of two sections show whole on one screen at 7 of 51 scroll positions (13.7%; at scroll 2200, 2250, 2300, 2350px), here with "Woman Shawl": at most 3% on a desktop (SR-5) Target: `div.footer-top > div.footer-links > nav.footer-primary > h2 "Mavora"`.
- **container-edges** — a <a> at the top of the page, outside header.nav, main, footer.closing and nav.actionbar (SR-6) Target: `a.skip-link "Skip to content"`.
- **container-edges** — a <header> at the top of the page, outside header.nav, main, footer.closing and nav.actionbar (and 4 more like it: "Mavora.A good find.For e", "A good find.For every da", "Where would you like to ") (SR-6) Target: `header.site-header "Mavora. BrowseAbout MavoraHelp & contact"`.
- **container-edges** — a box runs 0-1440px, outside the container lines of section 1 at 80-1360px: full width is for background layers and grounds only (SR-6) Target: `main#main > div.site-content > section.store-hero "A good find.For every day.Something to w"`.
- **container-edges** — a box runs 0-1440px, outside the container lines of section 1 at 80-1360px: full width is for background layers and grounds only (SR-6) Target: `main#main > div.site-content > section.store-section.store-products "Take a closer look.A selection from the "`.
- **container-edges** — the h2 starts 1112px right of the container's left: every h1 and h2 starts on it, 2px either way (SR-6) Target: `div.footer-top > div.footer-links > div > h2 "Shopping"`.
- **container-edges** — the h2 starts 913px right of the container's left: every h1 and h2 starts on it, 2px either way (and 6 more like it: "Woman Shawl", "Woman Bordeaux Long Slee", "Woman Shawl") (SR-6) Target: `div.footer-top > div.footer-links > nav.footer-primary > h2 "Mavora"`.
- **split-pair** — the two columns of the split start 105px apart at the top (centred on each other): a split's columns are top-aligned, 8px either way (SR-8) Target: `main#main > div.site-content > section.store-hero > div.wrap.store-hero-grid "A good find.For every day.Something to w"`.
- **hero-fill** — the next section shows on the first screen: it starts at 840px on a 844px screen (the hero ends at 840px) Target: `section#categories "Where would you like to start?"`.
- **off-grid** — left edge at 201px, 17px off a common edge of its section at 184px (6 elements, like a:nth-of-type(5)) Target: `div.footer-links > div > details.device-archive > summary "Device guide archive"`.
- **menu-toggle** — the menu button ("Switch to dark theme") has no aria-expanded: a screen reader cannot tell the menu is open or shut Target: `header.site-header > div.wrap.header-inner > div.header-actions > button.icon-button.theme-toggle "Switch to dark theme"`.
- **edge-left** — starts at x 721.6; the lines are 80 and the column starts Target: `div.site-content div.store-hero-edit "Women's Fashion Electronics Home"`.
- **edge-left** — starts at x 105; the lines are 80 and the column starts Target: `div.site-content p.product-brand "DeFacto"`.
- **edge-left** — starts at x 105; the lines are 80 and the column starts Target: `div.site-content h2.shop-card-title "Woman Shawl"`.
- **edge-left** — starts at x 105; the lines are 80 and the column starts Target: `div.site-content p.shop-price "149 · currency unconfirmed"`.
- **edge-left** — starts at x 974.3; the lines are 80 and the column starts Target: `div.site-content h2.shop-card-title "Woman Bordeaux Long Sleeve Blous"`.
- **edge-left** — starts at x 974.3; the lines are 80 and the column starts Target: `div.site-content p.shop-price "349 · currency unconfirmed"`.
- **lines** — headings and leads start on 3 lines (x 80, 105, 974.3); the page has 80 and one split line Target: `page`.

### Initial checker warnings

- {"check":"copy-actions","where":"(the page)","msg":"the main action \"Browse all products\" does not read word for word the same in the closing section","fix":"few actions, one wording: at most 2 in the hero, the main action word for word in nav, hero and close","widths":[1440],"from":"consistency"}
- {"check":"section-gaps","where":"main#main > div.site-content > section.store-section.store-products / footer.site-footer","msg":"140px between these sections, -26% against the median 189px of gaps at a change of ground","fix":"use one gap between sections (all within 25% of each other)","widths":[1440],"from":"consistency"}
- {"check":"links","where":"div.wrap.header-inner > div.header-actions > nav.commerce-access > a:nth-of-type(1) \"Cart\"","msg":"\"Cart\" goes to /cart/, which does not exist here","fix":"point every link at a real section, page or file","widths":[1440],"from":"consistency"}
- {"check":"links","where":"div.wrap.header-inner > div.header-actions > nav.commerce-access > a:nth-of-type(2) \"Account\"","msg":"\"Account\" goes to /account/, which does not exist here","fix":"point every link at a real section, page or file","widths":[1440],"from":"consistency"}
- {"check":"links","where":"div.footer-top > div.footer-links > div > a:nth-of-type(3) \"Wishlist\"","msg":"\"Wishlist\" goes to /wishlist/, which does not exist here","fix":"point every link at a real section, page or file","widths":[1440],"from":"consistency"}
- {"check":"links","where":"div.footer-top > div.footer-links > div > a:nth-of-type(5) \"Your orders\"","msg":"\"Your orders\" goes to /account/orders/, which does not exist here","fix":"point every link at a real section, page or file","widths":[1440],"from":"consistency"}
- {"check":"photo-set","where":"div.category-grid > a.category-tile:nth-of-type(7) > div.category-image > img \"1681511368164.png\"","msg":"19 photographs in more than one look: lightness from 0.28 to 0.97; saturation from 0.01 to 0.46; warm and cool photographs mixed (b* -8 to +27); the odd one out is 1681511368164.png","fix":"grade the photographs to one look (light, colour, warmth), or replace the odd one out","widths":[1440],"from":"consistency"}
- {"check":"nav-family","where":"header.site-header","msg":"the nav's links come in 3 sizes (14, 13, 16px)","fix":"keep one nav on every screen: the same bar, fill, links and type","widths":[1440,390],"from":"consistency"}
- {"check":"one-screen","where":"section#categories \"Where would you like to start?\"","msg":"1 section is shorter than the screen, so the next one's heading or picture shows with it: \"Where would you like to start?\" is 785px of the 900px under the nav, and \"Take a closer look.\" shows below it","fix":"give each section the screen (min-height: 100svh less the nav, its content centred), or join two short ones into one","widths":[1440],"from":"consistency"}
- {"check":"product-shown","where":"(the page)","msg":"no picture on this product page shows the products: none of its pictures says what it shows (no alt text)","fix":"show the products itself: the client's photographs, a render or a print object of it (assets/objects), never mood stock in its place","widths":[1440],"from":"consistency"}
- {"check":"visual-empty","where":"div.shop-grid > article.product-card.shop-card:nth-of-type(2) > a.shop-card-image > img \"picture 1680403266739-cover.jpeg\"","msg":"the picture 1680403266739-cover.jpeg is nearly empty at 1440px: 2 colours in its 409x260px, 90.6% one colour (a thin line drawing or a logo can be this plain: look at it)","fix":"make the visual draw at this width: a picture that loads, an effect that renders, or its still fallback; never an empty ground or frame","widths":[1440,390],"from":"consistency"}
- {"check":"visual-empty","where":"div.shop-grid > article.product-card.shop-card:nth-of-type(3) > a.shop-card-image > img \"picture 1680403156501-cover.jpeg\"","msg":"the picture 1680403156501-cover.jpeg is nearly empty at 1440px: 4 colours in its 409x260px, 92.1% one colour (a thin line drawing or a logo can be this plain: look at it)","fix":"make the visual draw at this width: a picture that loads, an effect that renders, or its still fallback; never an empty ground or frame","widths":[1440,390],"from":"consistency"}
- {"check":"nav","where":"header.site-header > div.wrap.header-inner > nav.primary-nav > a:nth-of-type(3) \"Help & contact\"","msg":"the nav is lopsided: its last item ends 13px inside the content's edge (370px), while its first starts on the other edge","fix":"start the nav's first item and end its last on the content's two edges","widths":[390],"from":"consistency"}
- {"check":"tap-size","where":"article.product-card.shop-card:nth-of-type(1) > div.product-info > h2.shop-card-title > a \"Woman Shawl\"","msg":"a 130x27px tap target: under the 44px a phone needs","fix":"make every link and control outside running text 44px tall on a phone: display: inline-flex; align-items: center; min-height: 44px (a footer list then needs no gap), a 44px small button, or a transparent ::before laid past the box","widths":[390,320],"from":"consistency"}
- {"check":"tap-size","where":"div.wrap > div.footer-top > div:nth-of-type(1) > a.brand \"Mavora.\"","msg":"a 118x28px tap target: under the 44px a phone needs","fix":"make every link and control outside running text 44px tall on a phone: display: inline-flex; align-items: center; min-height: 44px (a footer list then needs no gap), a 44px small button, or a transparent ::before laid past the box","widths":[390,320],"from":"consistency"}
- {"check":"section-gaps","where":"section#categories / main#main > div.site-content > section.store-section.store-products","msg":"109px between these sections, +27% against the median 86px","fix":"use one gap between sections (all within 25% of each other)","widths":[390],"from":"consistency"}
- {"check":"photo-set","where":"div.category-grid > a.category-tile:nth-of-type(9) > div.category-image > img \"1681511156008.png\"","msg":"17 photographs in more than one look: lightness from 0.28 to 0.96; saturation from 0.01 to 0.49; warm and cool photographs mixed (b* -8 to +27); the odd one out is 1681511156008.png","fix":"grade the photographs to one look (light, colour, warmth), or replace the odd one out","widths":[390],"from":"consistency"}

Findings are retained for review. No checker files were edited, no findings hidden and no waivers added.

