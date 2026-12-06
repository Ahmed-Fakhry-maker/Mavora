---
name: Mavora
description: A clear, practical laptop discovery and comparison guide.
colors:
  bg: "#f7f8fa"
  surface: "#fff"
  ink: "#18202b"
  muted: "#596371"
  border: "#dfe3e9"
  blue: "#1458cc"
  blue-hover: "#0d45a5"
  stage: "#e9eff9"
  soft: "#eef1f5"
  dark-bg: "#101720"
  dark-surface: "#18222f"
  dark-ink: "#edf2f8"
  dark-muted: "#acb8c9"
  dark-border: "#334154"
  dark-blue: "#83adff"
  dark-blue-hover: "#a2c1ff"
  dark-stage: "#e1e8f4"
  dark-soft: "#222e3d"
typography:
  display:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(44px, 4.5vw, 66px)"
    fontWeight: 650
    lineHeight: 1.13
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(34px, 4vw, 58px)"
    fontWeight: 650
    lineHeight: 1.12
    letterSpacing: "-0.045em"
  section:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "clamp(28px, 2.65vw, 38px)"
    fontWeight: 650
    lineHeight: 1.22
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "21px"
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "16px"
    lineHeight: 1.9
  label:
    fontFamily: "Manrope, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 650
rounded:
  radius: "12px"
  field: "6px"
  button: "7px"
  control: "8px"
  panel: "10px"
spacing:
  compact: "12px"
  control: "18px"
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
    padding: "12px 22px"
  button-primary-hover:
    backgroundColor: "{colors.blue-hover}"
  button-light:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.blue}"
    rounded: "{rounded.button}"
    padding: "12px 22px"
  icon-button:
    rounded: "{rounded.control}"
    width: "44px"
    height: "44px"
  catalog-field:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "0 12px"
    height: "46px"
  product-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
  shortlist-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "14px 18px"
---

# Design System: Mavora

## Overview

**Creative North Star: "Clear technology"**

Mavora uses the user-confirmed clear technology direction: off-white, deep ink, cobalt actions and pale blue device stages. Local Manrope type, fine borders and restrained corners give the English laptop guide one visual language across discovery, comparison and reading.

The built system is practical and precise. Real device imagery and useful controls carry the page; compact catalog panels and calm reading columns support decisions. A short hero entrance and the live shortlist supply motion without interrupting use.

**Key Characteristics:**

- Device-led imagery on pale stages.
- Flat bordered surfaces with selective blue emphasis.
- Compact controls and generous reading space.
- Explicit demo information and visible unknowns.

Source of truth: `src/styles/site.css`, `src/templates/` and `src/scripts/`. These documents describe the completed generated HTML/CSS/native-module implementation. The Impeccable engine was unavailable; extraction is source-based, without engine-generated concept or detection output.

## Colors

Cobalt is the primary accent; cool off-white, ink and slate neutrals hold the interface together. Frontmatter names mirror the CSS roles; `dark-` entries are their alternate theme values. The sidecar's eight-step tonal ramps are synthesized preview metadata, not additional shipping colors.

### Primary

- **Cobalt action** (`blue`): primary actions, the brand mark, selected comparison controls and keyboard focus. `blue-hover` strengthens interactive state.
- **Pale device blue** (`stage`): hero and detail image stages. It stays light in both themes to preserve device visibility.
- The comparison invitation uses fixed cobalt with white content in both themes. Its white button retains cobalt text. These are intentional fixed-color surfaces, rather than dark-theme token substitutions.

### Neutral

- **Cool paper** (`bg`): the page canvas and field fill.
- **Clean surface** (`surface`): header, footer, product cards, toolbar and shortlist.
- **Deep ink** (`ink`): headings and primary information; **slate** (`muted`) handles supporting copy.
- **Fine divider** (`border`): outlines and row separators; `soft` is a declared neutral theme role, currently without a selector consumer.
- Product image wells remain light neutral; guide illustrations also use quiet green and warm paper accents locally. These illustration colors do not introduce additional action roles.

**The Theme Role Rule.** Use semantic CSS variables for interface surfaces and text. Preserve the fixed light device stages and comparison invitation when applying dark mode. Primary button text switches to dark ink in dark mode; the frontmatter component recipes describe the default light theme.

## Typography

Manrope is the single display and body family, loaded locally as a variable TrueType font with swap behavior and Arial/sans-serif fallbacks. The wordmark uses a heavier weight (750), a geometric inline mark and a blue period.

Headings use tight tracking and balanced wrapping. The display role belongs to the home hero; the headline role is the global heading default. Page, product and article headings have explicit contextual sizes in the stylesheet. Section headings and titles use the frontmatter roles. Body describes reading prose; general paragraphs use a shorter line-height (1.7), while leads use (1.8). Labels and supporting metadata are compact and sentence case, generally (12px); navigation is (14px, 600).

The article title is limited to (18ch), its lead to (60ch), and the reading body to (680px). Prices use tabular numerals. At phone widths the hero display is (45px), reducing to (38px) below the narrowest breakpoint. Keep contextual overrides in the shared stylesheet rather than introducing a second type family.

## Layout

The centered wrapper caps at (1280px), with a total horizontal subtraction of (112px). At (1150px) and below it subtracts (64px); at (600px) it subtracts (40px); at (359px) it subtracts (32px). The header height is (80px), then (72px) below (850px), then (68px) below (600px). It is positioned in normal flow.

Product and guide grids use three equal columns and (24px) gaps. Products become two columns below (850px); both grids become one column below (600px). The hero, product detail, comparison invitation and information pages stack at the phone breakpoint. Desktop section rhythm is (88px), then (64px), then (48px). Content groups commonly use (24px) and (32px); these are recurring values rather than an enforced mathematical scale.

Catalog controls use a four-column grid, then a full-width search above three controls below (850px), then two columns with the final select spanning the row below (600px). Comparison retains a genuine table inside a keyboard-focusable horizontal scrolling region. Its minimum width is (650px), explicitly (660px) on phones; explanatory text announces the scroll affordance.

The shortlist floats above the bottom edge, capped at (900px). Product names disappear below (1150px) while thumbnails, removal labels and the count remain. Phone spacing tightens further; the footer receives bottom clearance when the bar is present.

## Elevation & Depth

The interface is flat by default: borders, pale imagery wells and white surfaces create hierarchy. The floating shortlist uses the structural shadow (`0 12px 48px #10172026`). Small shadows belong only to the paper and specification illustrations in guide art (`0 8px 20px #18202b0a` and `0 4px 8px #334e400a`). Product cards move slightly and change border color on hover without acquiring shadows.

## Shapes

The recurring surface corner is gently curved (`radius`); forms, buttons and icon controls use the smaller frontmatter radii. The home image stage has a slightly wider corner (14px), guide illustrations use (10px), and selected gallery thumbnails use a blue border (2px). Thin borders are normally (1px). Circular arrow affordances are confined to the device-stage link; the broader interface uses restrained rectangles.

## Components

**Buttons and links.** Primary buttons have a minimum height (50px), compact buttons (42px), and common icon controls (44px). Buttons use (14px, 650) type, a blue fill and a small upward hover translation (1px); active press moves down (1px) and scales to (0.985). Light buttons serve the cobalt comparison invitation. Underlined text buttons handle clearing and removal; arrow links underline and move their icon (3px). Disabled buttons use opacity (0.6) and a wait cursor.

**Product cards.** A light image well contains the whole device with `object-fit: contain`; imagery uses multiply blending on the pale background. The lower surface contains brand, linked title, demo price disclosure and separate detail/compare actions, with (24px) desktop padding. Hover raises the card (2px), strengthens its border and scales the image to (1.03). Compare toggles expose pressed state, change plus to check and update their label.

**Catalog fields.** Visible labels precede native search/select controls. Fields use the background role, a thin divider border, compact type and the field corner. Search has a leading inline search icon and additional left padding (38px). Result counts and feedback use polite live status. Reset remains a text action.

**Live laptop cards.** Configuration tabs use the same surface, (12px) corners, pale blue imagery, Manrope and cobalt selection border. Cards retain native links without JavaScript and keyboard tab selection with it. Known models reuse local model-family photos; other records show explicitly labeled illustrative references. Retrieving a full record updates the card name and photo together. Images never assert a verified configuration appearance.

**Navigation.** Browse, About Mavora, and Help & contact are the three primary links, in that order in the shared header and footer. Primary links use ink and (650) weight; hover/current state uses cobalt, with a blue underline in the header. Below (850px), the same three links occupy a permanently visible, equal-width row below the brand and theme control, with (56px) targets. No menu or JavaScript is required to find them. Device specifications remain a secondary text link; categories, comparison and guides remain in the contextual Browse navigation and footer device tools. Theme control updates its accessible name and pressed state.

The shared header, content region and footer appear on every route. The Browse/search row, category tabs and section links appear only within Browse-related routes: collections, search, device details, specifications, comparison and guides. Home, About Mavora, Help & contact, Privacy and error pages show their own content directly below the header. Search spans both sample collections, shows every prefix match in a scrollable list and opens the full results at `/search/`. It stacks below Browse on phones and keeps the same wrapper edges. Native links and a GET form preserve navigation and server-rendered search without JavaScript. The content region has a minimum height so short and empty pages keep the footer below the main window.

**Gallery and comparison.** Thumbnails are native buttons with accessible names and pressed states. The comparison table has row/column headers, a caption and removable products; missing specifications remain visibly “Not provided.” The differences control is a native checkbox. Empty states retain a clear browse action.

**Shortlist and feedback.** Up to three selected devices appear in the floating shortlist with individual labeled removal controls, Clear and a counted comparison link. A compact ink toast announces feedback politely. Selection and theme preferences tolerate unavailable local storage. Search/filter/shortlist controls are progressively enabled; generated product content and guide links remain useful without JavaScript.

**Motion and access.** State transitions typically last (180ms) using `cubic-bezier(0.2, 0.8, 0.2, 1)`; image scaling lasts (600ms), guide movement (400ms). Only the home hero entrances: (900ms), a (12px) rise from opacity (0.65), with the stage delayed (80ms). Reduced-motion preference removes animation and transitions. Keyboard focus is a blue outline (3px) offset (5px); preserve the skip link, real labels, semantic headings and inline decorative SVGs hidden from assistive technology.

## Do's and Don'ts

### Do:

- **Do** reuse semantic theme roles, local Manrope, fine borders and gently curved surfaces.
- **Do** show the whole device on a light image stage and preserve useful labels at narrow widths.
- **Do** retain visible keyboard focus, polite feedback and reduced-motion behavior.
- **Do** keep demo price and missing-information disclosures beside the information they qualify.

### Don't:

- **Don't** invent specifications, currency symbols, ratings, stock claims or purchase affordances.
- **Don't** turn pale product stages dark when switching the interface theme.
- **Don't** replace the comparison table's accessible overflow with clipped columns.
- **Don't** add recurring motion or decorative card shadows to the flat interface vocabulary.
