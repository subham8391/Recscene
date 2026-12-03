# Design-system research for a dark-first, native-feeling Mac creator app

Gathered 2026-12-03. Numbers are quoted from the sources; palette ratios were computed with the WCAG 2 formula.

## Admired apps
- **Linear**: Inter Display for headings, Inter for body; colour generated in LCH from three variables (base, accent, contrast); surfaces separated by elevation; "Don't compete for attention you haven't earned", "Structure should be felt not seen"; dividers cut, sidebar dimmed, neutrals moved to "a warmer gray that still feels crisp" with a warning that too warm "risks looking muddy" (https://linear.app/blog/how-we-redesigned-the-linear-ui, https://linear.app/blog/behind-the-latest-design-refresh).
- **Raycast**: "fast, simple, and delightful"; outline icons with a bolder stroke; a bottom action bar with shortcuts inline; the 2026 rewrite adopts Liquid Glass and keeps desktop conventions: no pointer cursor, no hover highlight on most controls, native popovers, "would they think it's a regular Mac app?" (https://www.raycast.com/blog/a-technical-deep-dive-into-the-new-raycast).
- **Things 3**: white space, bold type, splashes of colour; a task pops into a card while the list fades; for OS 26 adjusted curvature and spacing and added "a touch of glass in the sidebar" while staying "unmistakably Things" (https://culturedcode.com/things/blog/2025/09/things-for-os-26/).
- **Craft**: only Apple's San Francisco family; light and dark both complete (https://www.macstories.net/reviews/craft-review-a-powerful-native-notes-and-collaboration-app/).
- **Figma UI3**: "Center your ideas, not Figma's UI"; slim bottom toolbar, collapsible panels; backlash about small type and hidden affordances (https://www.figma.com/blog/behind-our-redesign-ui3/).
- **Superhuman**: every interaction under 100 ms; shortcut hints in the UI; minimal animation (https://blog.superhuman.com/superhuman-is-built-for-speed/).
- **Pixelmator Pro**: dark single window, monochrome icons, translucent panels; cost: small grey type gets hard to read.
- **Screen Studio** (to differ from): cinematic copy, the gradient wallpaper with a padded drop-shadowed frame as the hero, a cool dark UI with a purple accent, a ⌘K menu. **Cap** and **Tella** publish no design language.

## Apple's macOS 26 direction (Liquid Glass)
- Glass is a functional layer for controls and navigation that floats above content; never in the content layer; use sparingly; never glass on glass (https://developer.apple.com/design/human-interface-guidelines/materials, https://developer.apple.com/videos/play/wwdc2025/219/).
- Colour sparingly on glass; emphasise one primary action; put brand colour in the content layer; ship light and dark even if one is the default (https://developer.apple.com/design/human-interface-guidelines/color).
- Concentric corners: fixed radii for fixed shapes, capsules for large controls, nested radius = parent radius − padding; Mac windows with toolbars take a larger radius (https://developer.apple.com/videos/play/wwdc2025/356/).
- Sidebars inset, content flows behind; scroll-edge blur replaces hard dividers; hierarchy through layout and grouping; group bar items by function and frequency.
- Type: bolder, left-aligned; macOS text styles Body 13/16, Callout 12/15, Subheadline 11/14, Footnote and Caption 10/13, Title 3 15/20, Title 2 17/22, Title 1 22/26, Large Title 26/32; default 13 pt, minimum 10 pt; avoid light weights (https://developer.apple.com/design/human-interface-guidelines/typography).
- Pattern for keeping a brand: glass on sidebar and toolbar only, concentric radii, system colour semantics, brand in content and accent.

## Token conventions
- Radix 12-step scales: 1–2 backgrounds, 3–5 element states, 6–8 borders, 9–10 solids, 11–12 text (https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale). Sand dark: #111110, #191918, #222221, #2a2a28, #31312e, #3b3a37, #494844, #62605b, #6f6d66, #7c7b74, #b5b3ad, #eeeeec.
- Primer names by property (bgColor, fgColor, borderColor with default/muted/emphasis); step 8 minimum for interactive borders, step 9 for text on 0–4 (https://primer.style/foundations/color/overview).
- Atlassian: text / text.subtle / text.subtlest; elevation sunken/default/raised/overlay, raised surfaces lighter in dark mode; radius 2, 4, 6, 8, 12, 16, full; focus ring radius = component + 2 px, 2 px outside (https://atlassian.design/foundations/elevation, https://atlassian.design/foundations/radius).
- Type for dense UI: Polaris 12/13/14/16/20/24; Geist label 12/13/14, copy 13/14/16; Primer line heights on a 4 px grid.
- Spacing: 4-based (Geist 4, 8, 12, 16, 24, 32, 40, 64, 96; Polaris adds 6 and 20).
- Dark rules: never #000 in the window; elevation by lighter surfaces; saturated accents "vibrate", use lighter tones for 4.5:1 (Material).

## Palette directions (WCAG 2 ratios)
- **A. Warm graphite + amber**: bg #161513, surface #1E1C19, raised #262320, border #33302B, text #ECE8E1 (14.9:1), secondary #A8A29A (7.2:1), accent #E8A33D (8.5:1 as text; black labels on it 9.7:1, white fails).
- **B. Cool slate + coral**: bg #0F1216, text #E6EAF0, accent #FF7A6B (dark labels).
- **C. Ink + electric lime**: bg #0B0C0E, accent #C8F55A (vibrates; recording state only).
- **D. Paper light**: bg #F6F4EF, surface #FFFFFF, border #E2DED6, text #1C1B19 (15.7:1), secondary #5E5A53 (6.2:1), accent #B5470F (4.9:1; white on it 5.4:1).

## 12 decisions a design system must make
Typeface; base size and scale; line-height grid and row height; neutral temperature and the one base value; darkest surface (never #000, video on a darker well); elevation model; border policy; accent discipline (one accent, primary action and recording only); glass scope; radius system; focus and selection; motion budget (<100 ms response, expressive motion only on the object acted on).
