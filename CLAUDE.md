# Recscene

A macOS screen recorder that turns a capture into a polished video automatically. Motto: "Record the screen. Make it a scene."

## Before building anything
- Read `docs/DECISIONS.md`. It is the source of truth for product and architecture decisions and lists the open ones. Do not settle an open question in code; ask.
- Check the feature's milestone in `docs/FEATURES.md`. Build only what the current milestone needs.
- The feature behaviour is specified in `docs/research/screen-studio-feature-specs.md` (292 numbered specs of the competitor). When a spec number is cited in a task, read that spec first; Recscene matches the behaviour unless DECISIONS.md says otherwise.
- The UI follows the design system in `design/system/` (tokens, components, and the boards the audit measures against; the full system is the Artifact linked in `docs/design/README.md`). `src/renderer/src/styles/tokens.css` is the only source of colour, type and size. Do not invent new colours or sizes; when a board and the app differ, settle it in the tokens or the components, then both sides. `design/canvas/` is the earlier parity design, kept for history.

## Architecture rules
- `src/core/**` is pure TypeScript: no Electron, React or Node imports (ESLint enforces it). Everything testable lives here first.
- The renderer talks to the system only through `window.recscene`, defined in `src/preload/index.ts`. Add a typed function there and a handler in `src/main/`; never widen `webPreferences`.
- Project data stays on the user's Mac in a `.recscene` project bundle. Nothing is uploaded unless the user shares a link (not built yet).
- Accounts are Supabase Auth with Google sign-in (`src/main/auth.ts`, schema in `supabase/`, project keys from `.env`). The renderer never holds a token; it only sees `AccountState` over IPC. The licensing model is still open (Q1), so nothing is gated on being signed in.
- Native capture lives in the Swift helper `native/RecsceneCapture` (protocol in its README); `src/main/capture.ts` drives it and `src/main/recording.ts` turns a stop into a `.recscene` bundle. Never fake recording with `desktopCapturer`. Build it with `npm run build:native` (runs inside `dev` and `build`).
- The Director (`src/core/editor/director.ts`, `src/main/director.ts`) turns a ⌘K sentence into a plan of fixed step kinds applied as one undo; new editor abilities get a step kind there, with a parser case and an executor case, never free-form execution.
- The editor (`src/renderer/src/editor/`) is driven by one action registry in `src/core/editor/actions.ts`: every keyboard shortcut, ⌘K command, shortcuts-guide row and application-menu item goes through `run(id)` in `Editor.tsx`. Add a new editor action there, not as an ad-hoc key handler. Project media is served by the `recscene-media://` scheme (`src/main/project.ts`), which only serves files directly inside a `.recscene` bundle.

## Working loop
- Every feature lands with unit tests in `src/core` (vitest) and passes `npm run check` before it is pushed.
- Commits are small and named after the feature; `main` is always runnable with `npm run dev`.
- Do not run `npm run dist` or sign anything in CI yet; the signing identity is not set up.

## Commands
`npm run dev` · `npm run check` (typecheck + lint + test) · `npm test` · `npm run build` · `npm run dist`
