# Recscene design

The design system is the Artifact "Recscene Design System" (https://claude.ai/artifact/LhP8QZ4x9fPpbTbURVdXDv; Tungsten and Paper themes, the three verbs, the Story strip, purposes, share targets, the summary toast, the Director), with the research in `docs/research/2026-12-03-redesign/`. Its tokens, components and the boards drawn from them are in `design/system/` (see the README there); every migration step landed between 2026-12-03 and 2026-12-10 (DECISIONS.md).

## Boards from the system (`design/system/boards/`)
Editor · Story, Editor · Tracks, Summary toast, Director plan, Share, Record, Settings · Advanced, each at 1280 × 800 in both themes (`?light`). They are the reference the design audit measures the app against (`scripts/design-audit/README.md`).

## Tokens
`src/renderer/src/styles/tokens.css` is the token set in CSS (Tungsten dark `#161513` with the amber accent `#e8a33d`, Paper light `#f6f4ef` with `#b5470f`; system font at 13/16; mono timecodes; spacing, radii 4/6/8/12/16, shadows; rows 28, controls 32 and 24, rail 64, inspector 320, timeline 232, title bar 48). The canvas's old names (`--panel`, `--line2`, `--text3`, the track names) remain as aliases in the stylesheets.

## The previous canvas (`design/canvas/`, history)
The complete UI lives in `design/canvas/` as a Claude Design canvas (31 artboards). The same canvas is published at https://claude.ai/artifact/TNgyi7613cUPzPLpf3iWDp (private; ask the owner for access).

## Boards
- **Design system** — tokens, type scale, components in light and dark.
- **Laptop 1280×800** — Editor (Zooms, Camera & Layouts, Transcript, Cursor, Background & Screen, Masks, Audio), Recording picker over the desktop, Export & share, Settings, Projects home. Light variants import the dark board with `theme="light"` so the two modes never drift apart.
- **Tablet 1024×768** — two-pane editor with the inspector as a side sheet; recording picker.
- **Mobile 390×844** — companion role: projects home, record, single-column editor with a bottom sheet, export.
- **Remaining areas (row 4)** — Clips, Shortcuts, Captions and Enhance (4.1.0: clarity, loupe, looks and LUT studio, fillers, voiceover) panels; the Presets popover; the recording flow (area selection with saved sizes, countdown, floating widget, menu bar item, speaker notes, permissions); the shared video web page with comments; Settings › Account with the trial, expired, refunded and signed-out states as a tweak.

## Canvas tokens (superseded)
`src/renderer/src/styles/tokens.css` now carries the new system's tokens (Tungsten dark `#161513` with the amber accent `#e8a33d`, Paper light `#f6f4ef` with `#b5470f`; system font; mono timecodes; spacing, radii, shadows and sizes), with the canvas's old names kept as aliases until the stylesheets move over. The shared controls, sections, disclosures, the title bar verbs and the stage toolbar follow the system too (2026-12-03), and so do the Story strip of scene cards over the Tracks view and the nine-area rail (Look, Zooms, Cursor, Camera, Audio, Captions, Overlays, Enhance, Clips); the picker's purpose pills, the export dialog's share-target rows the stage toasts with the summary card, and the Director's plan mode in ⌘K followed. The boards below still show the previous palette (Inter, accent `#5F45F0` / `#8F79FF`) and are redrawn in the last migration step.

## Breakpoints
| Device | Size | Rail | Inspector | Timeline |
| --- | --- | --- | --- | --- |
| Laptop | 1280×800 | 68 | 312 | 236 |
| Tablet | 1024×768 | 56 | 340 side sheet | 200 |
| Mobile | 390×844 | tab bar | bottom sheet | scrubber strip, 44 px targets |

## Editing the canvas
Open the artifact link, or edit the `.dc.html` files here and republish them. Each board is one file; `canvas.json` is the index with positions, order and sticky notes.
