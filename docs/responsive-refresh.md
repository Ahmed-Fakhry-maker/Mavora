GATE: FAIL 50 (round 1 of 3)

# Responsive design refresh

Updated 12 December 2026.

The storefront keeps its existing category photographs and local Manrope font. Warm ivory (#f8f7f3), navy (#142638), cobalt (#2359d9), white and pale blue-gray (#edf1f7) now share consistent roles across the interface, with corresponding dark-theme colors.

Photo labels sit within rounded image tiles. Hero images and actions stack on phones; product metadata wraps, search uses readable mobile text, and product cards use one column below 360px. The larger footer wordmark and favicon follow the same identity.

The Mavora mark draws on entry while its letters arrive in sequence. Pointer entry and keyboard focus trigger a short letter wave. Reduced motion suppresses both effects and cancels active waves if the preference changes. The accessible link name remains “Mavora home.” Browser chrome follows the selected theme, and document titles identify individual pages.

## Validation

- Production build passed.
- All 66 unit tests passed.
- Four existing browser scenarios passed, covering navigation, theme persistence, accessibility, search, wishlist, cart and demo checkout.
- Browser assertions passed for 78 route/width combinations without horizontal overflow or overlapping header controls. Pages: home, shop, product, cart, sign-in and help. Widths: 320, 359, 360, 390, 640, 768, 820, 850, 851, 875, 900, 1024 and 1440px.
- Wordmark entrance, pointer and keyboard waves, reduced-motion suppression and live cancellation passed.
- Homepage WCAG A/AA scans found zero violations in light and dark themes at 390px. Browser theme color matched the dark palette.
- Desktop and phone previews were visually inspected. Additional tablet and dark previews are stored locally under `.taste-skill/refresh-*.png`.
- `git diff --check` passed.

## Design gate limitations

The design skill gate did not pass: it reported 50 findings and 19 warnings. Its landing-page conventions expect screen-height sections, direct `main > section` markup, kit-specific motion classes, a single large hero product, and headings on the outside wrapper. This storefront retains its shared content wrapper, department hero, repeated product cards, inset card content, accessible heading hierarchy and content-driven section heights. The checker also identifies the theme toggle as a menu toggle. No waivers were added and no findings were hidden. Functional and accessibility results are reported separately above.

The complete findings are recorded in the local [gate output](../.taste-skill/responsive-gate.txt) and [structured report](../.taste-skill/gate.json). These generated reports are ignored by Git.

No new photographs, product claims, dependencies or external fonts were introduced. Existing illustrative imagery and its provenance remain. Canonical-domain configuration remains an existing deployment task; no new contact forms or stand-in contact details were added.
