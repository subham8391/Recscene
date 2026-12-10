# Recscene design system, in the repo

The system itself lives in the Artifact "Recscene Design System" (https://claude.ai/artifact/LhP8QZ4x9fPpbTbURVdXDv): principles, the Record / Make / Share screens, the Director, the feature map, the migration order and sixteen components. This folder holds what the app and the audit need from it:

- `tokens.json` — the token set the artifact publishes. The app's `src/renderer/src/styles/tokens.css` is the CSS form of it, in both themes, and is the only source of colour, type and size for the app and the boards.
- `bundle.css` — the components as CSS (`.rs-*`). Kept in step with the artifact by hand; a fix here goes there too (and the other way round).
- `board.css` — the editor shell at laptop size (1280 × 800) for the boards, on the app's tokens.
- `boards/` — one HTML board per screen state, drawn from the components: Editor · Story, Editor · Tracks, Summary toast, Director plan, Share, Record, Settings · Advanced. Open any board in a browser; add `?light` for Paper. `boards.json` lists them with the app state each one stands for.

The boards are the audit's reference: `scripts/design-audit/system-board.sh <Board> <out-dir>` renders one headlessly in both themes and dumps its style inventory; `compare.mjs` then lists every metric where the app differs. Boards are drawn from the system, not traced from the app, so a difference is a question for one side or the other, settled in the tokens or the components first.
