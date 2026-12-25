---
name: Mavora
description: A clear, editorial retail storefront with Mavora blue.
colors:
  bg: "#f8f7f3"
  surface: "#ffffff"
  ink: "#142638"
  muted: "#5b6775"
  border: "#dce1e8"
  card-border: "#d3dae5"
  blue: "#2359d9"
  blue-hover: "#1946b5"
  stage: "#e9eff9"
  soft: "#edf1f7"
  dark-bg: "#101923"
  dark-surface: "#192634"
  dark-ink: "#f1f5fb"
  dark-muted: "#b4c1d2"
  dark-border: "#334355"
  dark-card-border: "#43576d"
  dark-blue: "#a6c1ff"
  dark-blue-hover: "#c0d3ff"
  dark-stage: "#e9eff9"
  dark-soft: "#1e2d3e"
typography:
  display:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(48px, 5.8vw, 84px)"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.025em"
    wordSpacing: "0.04em"
  headline:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(36px, 4vw, 58px)"
    fontWeight: 650
    lineHeight: 1.12
    letterSpacing: "-0.035em"
  section:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(28px, 3vw, 42px)"
    fontWeight: 650
    lineHeight: 1.22
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "15px"
    lineHeight: 1.7
  label:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
rounded:
  radius: "16px"
  field: "6px"
  button: "10px"
  control: "10px"
  panel: "12px"
spacing:
  compact: "12px"
  control: "20px"
  content: "24px"
  group: "32px"
  mobile-section: "48px"
  tablet-section: "64px"
  section: "88px"
components:
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    padding: "12px 20px"
  button-primary-hover:
    backgroundColor: "{colors.blue-hover}"
  button-light:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "12px 20px"
  catalog-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
    height: "46px"
  filter-chip:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "8px 12px"
  product-card:
    textColor: "{colors.ink}"
  account-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "32px"
---

# Design System: Mavora

## Overview

**Creative North Star: "The everyday department store"**

Mavora gives a broad retail collection a calm, editorial setting. Warm paper, deep ink, real category photography and local Manrope create a generous first impression; the confirmed Mavora blue identifies actions and selections. Shopping has priority across the website.

The interface becomes denser where shoppers work: compact labels, native controls, clear prices and outlined product cards support browsing. Reading pages share the same edges and type family, with topic navigation and generous line spacing. Thin dividers and image wells organize content without decorative elevation.

**Key Characteristics:**

- Real category photography and contained product imagery.
- Warm neutral surfaces with Mavora blue actions and selections.
- Shared edges, compact shopping controls and generous reading columns.
- Visible disclosures and useful native navigation through unavailable states.

Source of truth: `src/styles/experience.css`, loaded after `src/styles/site.css`, shared templates in `src/templates/`, and native modules in `src/scripts/`. This document records the implemented cascade. The Impeccable engine was unavailable; this is source-based documentation, without an engine scan or generated concept claim. The page strategy remains in `.impeccable/briefs/storefront.md`.

## Colors

Warm paper and blue-gray ink give the retail collection a quieter setting; the existing cobalt remains the single action accent. Frontmatter records exact light and dark values. Sidecar tonal ramps are synthesized preview metadata, not additional shipping colors.

### Primary

- **Mavora cobalt** (`blue`): primary buttons, linked actions, selected categories, gallery selection and keyboard focus. `blue-hover` strengthens the action state.
- Dark mode uses a lighter blue for the same roles, with dark text on primary buttons.

### Neutral

- **Warm paper** (`bg`): page canvas and header.
- **Clean surface** (`surface`): fields, account panels and contained feedback surfaces.
- **Blue-gray ink** (`ink`) and **slate copy** (`muted`): primary and supporting information.
- **Fine divider** (`border`): category rows, form separation, topic boundaries and panel outlines.
- **Card outline** (`card-border`): stronger theme-aware boundaries around bordered tiles and photo wells.
- **Soft paper** (`soft`): notices and applied filters.
- **Pale archive blue** (`stage`): retained light imagery stages in the device guide archive. Retail product wells stay fixed white in both themes; featured category wells stay fixed warm gray (`#f0f1ee`).
- **Shop window** (`--field`, `--field-deep` in `window.css`): the cobalt field behind the home header, the home masthead and the footer name, and the darker shelf they stand on. Text on it is white; supporting text uses `--on-field-muted`.
- **Tint** (`--tint`): the finder section, resting card actions and hovered match rows. Icon buttons without a label use `--control` for a border that stays visible.

**The Theme Role Rule.** Use semantic theme variables for interface text and surfaces. Keep provider product imagery on its fixed white well in both themes.

## Typography

**Display Font:** Manrope, with Arial and sans-serif fallbacks.
**Body Font:** Manrope, with Arial and sans-serif fallbacks.

The local variable TrueType font supports weights (200–800) with swap loading. Balanced headings and restrained negative tracking make the large masthead feel related to compact product titles. No second display or label family is introduced.

### Hierarchy

- **Display:** the demo store's home masthead is set in units of the content width (224 of 1320, weight 600, letter spacing -0.05em), so its lines always fill the shop window. The frontmatter display role belongs to the masthead of the Route integration. At tablet widths it becomes `clamp(44px, 7.8vw, 64px)`; on phones, `clamp(35px, 8.8vw, 52px)` with line-height (1.13); below the narrowest breakpoint it is (31px).
- **Headline:** collection headings use the frontmatter role. Information headings use `clamp(38px, 4.6vw, 64px)` and a (20ch) maximum. Product titles use `clamp(30px, 3.2vw, 46px)` and line-height (1.2).
- **Section:** collection section headings follow the frontmatter section role. Information sections use (25px), with a smaller phone override.
- **Title:** product cards use the frontmatter title role; phone cards reduce to (14px), and narrow phones to (13px).
- **Body:** the base body follows the frontmatter role. Help and information prose uses line-height (1.9), with a reading column capped at (740px). Collection introductions cap at (65ch).
- **Label:** compact, sentence-case labels accompany native fields. Product brands use (11px), prices use tabular numerals, and currency disclosures remain directly beneath the amount.

## Layout

The shared centered wrapper caps at (1320px), subtracting (112px) from viewport width. At (1150px) it subtracts (64px), at (600px) it subtracts (40px), and below (359px) it subtracts (32px). Store sections use the frontmatter desktop, tablet and mobile section rhythm. The header remains in normal flow.

The header has an (88px) desktop rhythm. At (850px), brand and account/cart/theme actions form the upper row; the three primary links remain permanently visible in an equal-width lower row with (50px) targets. The masthead allowance becomes (130px). At compact desktop widths, account/cart text hides while accessible names and icon links remain.

The demo store's home page is a shop window (`window.mjs`, `window.css`). “A good find. For every day.” stands behind real products from the catalog, which rest on one shelf with their prices below it like shelf labels. Every product is a link. One unit is 1/1320 of the content width, so the scene keeps its proportions from tablet to desktop; phones show three products, a small drone and a full-width button. Below it: a wall of five department photographs, eight product cards, a finder written as a sentence, shopping help and, when there are any, recently viewed products. The Route integration keeps its earlier masthead, category photographs and category directory. The product collection uses three columns, reducing to two at tablet and phone widths and one below 360px.

The catalog places a (232px) filter sidebar beside results with a (40px) gap. Compact desktop uses (200px) and (28px); at tablet widths it stacks. Applied filters sit above the product grid. Product results become two columns at compact desktop; phone gaps tighten to (14px), with image heights (200px), then (170px) on narrow phones.

Product detail has media on the left and title plus information on the right, in a (1.1fr / 1fr) grid. On phones, the title comes first, gallery second and product information third. The main image scales from (560px) to (420px), then (340px). Thumbnail links become a horizontally scrolling strip on phones. Reviews use two columns, then one on phones. The full-width provenance sentence directly under “Reviews from Route” states that Mavora has not verified reviewer identities or purchases. When accounts are disabled, a Shopping availability note sits beside product information before reviews; the product page omits the duplicate footer service notice.

Information pages pair a (260px) topic navigator with the reading column, separated by (80px); compact desktop reduces both values. At tablet widths the navigator becomes a wrapping row above the content. Account, cart and checkout surfaces retain shared controls and bordered panels; split layouts stack on phones. Every page closes with the shop window's shelf: see Footer.

## Elevation & Depth

Retail surfaces are flat at rest and on hover: thin borders, warm tonal bands and fixed white product wells provide separation. Product cards have no box; their photo well gains a blue outline without acquiring shadows. The retained archive alone uses structural elevation for its floating shortlist (`0 12px 48px #10172026`); guide illustrations retain their small paper shadows. These archive effects do not define retail cards or account panels.

**The Flat Retail Rule.** Use dividers and tonal surfaces to group shopping content; product cards and account panels do not gain decorative shadows.

## Shapes

Image wells use the frontmatter surface corner; compact fields, buttons, chips and gallery links use the smaller control corners. Category rows and catalog tabs remain square-edged, separated by thin rules. Round arrows are confined to category-feature and product-image affordances. Account panels and empty states use contained borders with restrained corners.

## Components

### Buttons

Primary actions are compact and confident: minimum height (48px), weight (650), a blue fill and white text in light mode. Dark mode uses dark primary-button text (`#10213b`). Hover raises an action (1px); active press translates down and scales to (0.985). Secondary buttons use a surface fill, theme-aware ink and a thin border. Their dark hover uses the soft surface and blue text. Common text links preserve (44px) targets. Disabled commerce submissions lower opacity to (0.6) and use a wait cursor.

### Chips

Applied-filter chips use a soft fill, compact label and inline close icon. Each is a native link with an accessible removal label; removing one filter preserves the others and resets pagination. Category tabs are a separate horizontal, scrollable row with a blue underline and `aria-current` selection.

### Cards / Containers

Retail cards have no box. A square white image well with (16px) corners sits on the page, in both themes, and the price comes first below it like a shelf label, with the rating beside it. Title, brand and actions follow. Saving is a heart on the photo: top right, or bottom right on phones. Comparing is an icon button beside Add to cart. Both icon buttons carry their full name as text, which appears beside them on hover and keyboard focus. The provider image is contained rather than cropped. Hover or keyboard focus outlines the well in blue, underlines the title and fills the main action with blue. Account panels and empty states use surface fills and thin borders. Empty categories retain their identity and a useful browse action.

### Footer

Every page ends the way the home page begins. The name Mavora stands on the shelf at full content width, with no products on it. Department names and product counts hang below the shelf, aligned to their letters, and the link groups below follow the same lines. When the letters become too narrow for labels (a footer below 1100px), the labels move into two columns. The large M is the link home; the other letters are decorative and hidden from assistive technology. The Route integration shows the name and shelf without the departments.

### Inputs / Fields

Visible labels precede native inputs and selects, with a surface fill, thin border and the frontmatter field corner. Focus shifts the border to blue and retains the global outline. Phone fields use (16px) text. Price inputs remain a labeled two-field group. Results and form feedback use status semantics; errors remain readable alongside recovery actions.

### Navigation

Shop, About Mavora and Help & contact appear in that order in the shared header and footer. Current primary navigation has a blue underline; hover uses blue. Cart and account remain reachable in the header. On the home page the header sits on the cobalt field and holds the search field; at tablet widths and below, the field takes its own row.

Catalog filters are a native disclosure, open in server-rendered HTML. JavaScript closes it initially at tablet and phone widths; without JavaScript it stays open and usable. GET forms, pagination, category links and filter chips preserve navigation. Category selection resets other filters and pagination; product breadcrumbs and the continuation link return to the product's category.

### Product gallery

Gallery thumbnails are native image links with accessible labels and current state. JavaScript swaps the main image and updates `aria-current`; modified clicks preserve normal link behavior. Without JavaScript, the full provider image opens through its link. Product title placement follows reading order on phones rather than being buried beneath the gallery.

### Help topics and disclosures

Help uses a topic navigator and native answer disclosures with inline SVG plus/minus indicators. Opening an answer hides the vertical stroke, leaving the horizontal stroke visible. JavaScript opens the answer addressed by a topic link or URL hash. Without JavaScript, the disclosure summaries remain operable. About and Privacy use the same navigator, thin rules and reading measure.

### Motion, access and recovery

Shared easing is `cubic-bezier(0.2, 0.8, 0.2, 1)`. Things that come to rest on a shelf use `--settle`, which passes its end point slightly and returns. On arrival the shop window's products are set down one after another within (1.1s); nothing moves again until the shopper points at it.

Hover answers with what the thing would do. Products lift off their shelf and tilt, and the drone keeps floating while it is pointed at. Photographs lean in, arrows leave on the right and return from the left, underlines are drawn from the left, the heart beats, the cart swings, and the compare arrows turn over. Colors change for everyone. Movement on hover needs a fine pointer, and keyboard focus gets the same answer on products, departments, cards and links. All animations, transitions and smooth scrolling are removed for reduced-motion preference.

Global keyboard focus is a blue outline (3px), offset (5px). Preserve the skip link, real headings, visible form labels, accessible icon names and decorative SVG hiding. Theme and archive selection tolerate unavailable local storage. Approved provider images are enforced server-side; JavaScript replaces failed retail images with `/images/shop-unavailable.svg`. Provider failures show recovery actions, and unavailable accounts or checkout use shopper-facing explanations with a path back into browsing. Product-page shopping availability appears beside the product information, before the provider review section. The redesign does not enable any commerce feature gate.

## Do's and Don'ts

### Do:

- **Do** preserve Mavora blue, local Manrope and semantic light/dark roles.
- **Do** keep the three primary navigation links visible; use two-column retail cards on phones and one column below 360px.
- **Do** preserve native filters, gallery links, disclosures, keyboard focus and reduced-motion behavior.
- **Do** place provider, currency and availability disclosures beside the information they qualify.

### Don't:

- **Don't** invent commercial claims, currency symbols, stock, ratings or purchase capabilities.
- **Don't** mix device archive records, sample prices or comparison state into the Route shopping experience.
- **Don't** crop provider product imagery or darken its fixed white image well.
- **Don't** add decorative card shadows, or motion that repeats when nothing is being pointed at.

## Responsive and wordmark refresh

Warm ivory, deeper navy and refreshed cobalt share the same semantic roles in both themes. Search fields and buttons use 10px corners; product cards and image tiles use 16px. Photo labels retain a fixed white surface with navy text and cobalt arrows for readable contrast in either theme.

The logo mark serves as the initial M in the header, followed closely by “avora.” While the logo is hovered with a mouse or other fine pointer, the M repeats clockwise 120° turns with a small impact bounce and a brief pause at each angle, completing a full revolution every 3.6 seconds. Moving the pointer away stops the spin and restores the upright M. Touch devices keep the M still. The header mark draws once on load while the five letters arrive 55ms apart. Pointer entry and keyboard focus play a short staggered letter wave on the header wordmark independently of the rotating mark. Reduced motion disables the spin, CSS entrance and JavaScript wave, and changing that preference cancels active waves. The accessible link name remains “Mavora home.”

At 640px and below, search and primary actions fill the available width and product metadata can wrap. Below 360px the product grid uses one column with larger titles and a compact header. Native search, navigation and shopping forms remain available without JavaScript.
