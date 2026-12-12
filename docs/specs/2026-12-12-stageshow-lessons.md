# Lessons from stageshow — specification (2026-12-12)

Seven features drawn from how a faux-demo tool works (benjitaylor's `stageshow` skill: a rehearsal gate before filming, 10–16 s demos of three to five beats, a poster frame that tells the story alone, stage sizes for heroes and cards, a word budget on screen, reusable scripts) and one from 21st.dev's Agent Elements (streaming states). Each is a presentation of logic that already exists in `src/core`; nothing changes the project file except where noted. Every item lands on its own branch and PR with unit tests in `src/core`, a board in `design/system/boards/`, a design-audit pass, and `npm run check` green. Order of work: S1, S2, S3, S4, S5, S6, S7.

Boards: `design/system/boards/ShareChecks.html`, `Highlight.html`, `PosterFrame.html`, `ShareCards.html`, `CaptionBudget.html`, `DirectorRecipes.html`; the canvas copy is the Artifact "Recscene · from stageshow". Every board uses the system's tokens and components (`design/system/README.md`).

---

## S1. Checks before export (the rehearsal gate)

- **Kind:** feature. **Where:** `src/core/editor/checks.ts` (new), `ExportDialog.tsx`, `src/core/editor/shareTargets.ts`.
- **Why:** stageshow films nothing until a rehearsal passes and prints the visible faults. Recscene exports whatever is there. A list of what will look wrong, before the wait, is the honest thing the Share step is missing.
- **Behaviour wanted:** the export dialog gets a section **Before you export** under the share targets. It lists checks, each a row with a state dot (green passed, amber worth a look, coral will show), one sentence, and when one exists a **Fix** button that runs an existing action or edit. Checks, all pure functions of the project, clips and the chosen settings:
  1. *Zoom across a cut* — a zoom whose range straddles a cut or a removed span (coral). Fix: trim the zoom to the clip it starts in.
  2. *Caption off the frame* — captions on, position bottom or top, and at the chosen aspect the caption box falls outside the output frame or under a camera layout (amber). Fix: move captions to under-screen.
  3. *Silence at the edges* — more than 1.5 s of silence (speech ranges) at the start or the end of the output (amber). Fix: trim the clips to the first and last speech, less 300 ms.
  4. *Cursor leaves the frame* — with a crop set, cursor samples outside the crop for more than 500 ms while visible (amber). Fix: none; the row names the time.
  5. *Too long for the target* — output longer than the share target's limit: X and LinkedIn 2:20, Slack or email 5:00, Docs and GitHub 0:30 for a GIF (coral). Fix: opens Auto highlight (S2) when it exists, else the row names the overshoot.
  6. *Text too small* — 9:16 or 4:5 frame with the recording wider than 1600 px and no zooms (amber). Fix: add automatic zooms (`restoreDefaultZooms`).
  7. *Typing at 1×* — unresolved typing runs over 4 s (amber). Fix: speed the runs up to the remembered typing speed.
  8. *Camera hidden everywhere* — camera recorded, every layout and the default hide it (amber, informational).
  9. *Unfinished work* — a cutout layout in play with no matte yet, or a transcript being generated (coral; export already refuses the first).
  The section's heading reads "Before you export · 2 to look at" or "Before you export · all clear"; passed rows collapse behind "Show 6 passed". Export is never blocked by an amber row; a coral row keeps the Export button enabled but puts the row's sentence in the status line until Fix or Export again. Checks re-run on every settings or project change (they are cheap).
- **Design:** rows 28 px on the surface, a 6 px dot in `success` / `warning` / `record`, body text, a `btn--ghost btn--sm` Fix on the right; the heading is a section rule with a count in `text-secondary`. Dark and light. Board `ShareChecks.html`: the export dialog with three rows open, four passed collapsed.
- **Acceptance:** each check has a unit test with a project that trips it and one that passes; the Fix of 1, 2, 3, 6 and 7 changes the project in one edit (one ⌘Z); the audit shows no new DOM findings on the export state.
- **Tests:** `src/core/editor/checks.test.ts`.

## S2. Auto highlight (the 15-second cut)

- **Kind:** feature. **Where:** `src/core/editor/highlight.ts` (new), Enhance panel card, action `autoHighlight`, Director step kind `highlight`.
- **Why:** stageshow's demos run 10–16 s, three to five beats and a payoff. Recscene already knows the beats: click clusters (the automatic zoom ranges), speech spans, typing runs, markers and flags.
- **Behaviour wanted:** `highlightCut(project, clips, { targetMs, speech, typing })` scores candidate beats (a click cluster is 3, a flag 4, a sentence start 2, a typing run 1; beats within 1.2 s merge) and picks the best in order until the target is reached, always keeping the last 2 s of the recording as the payoff and never cutting inside a word. It returns the new clip list (the rest removed, kept parts with 250 ms of lead-in) and the list of kept beats for the summary. Targets: 15 s default, 30 s and 60 s. The Enhance panel gets a card **Highlight** with the three lengths and "Make the cut"; the Social clip purpose runs it once when the project opens if the recording is over 45 s (reported in the summary toast, one undo). Share check 5's Fix opens it with the target's limit. The Director gets `highlight {targetMs}`.
- **Design:** a card like Clarity's: title, one line, a `seg` 15 s · 30 s · 60 s, a primary button; after the cut the summary toast reads "Cut to 15 s · 4 beats kept". Board `Highlight.html`: the Enhance panel with the card, and the Story strip after the cut with the kept scenes and the removed spans.
- **Acceptance:** the cut never exceeds the target by more than one beat's length, keeps the ending, keeps whole words; unit tests on three synthetic recordings (clicks only, speech only, both); the summary names the beat count.
- **Tests:** `src/core/editor/highlight.test.ts`.

## S3. Poster frame

- **Kind:** feature. **Where:** `src/core/editor/poster.ts` (new), `Editor.tsx` thumbnail save, `ExportDialog.tsx` thumbnail, projects home.
- **Why:** stageshow's rule is that the still must tell the story alone. Recscene's thumbnail is whatever frame the playhead is on when the project saves.
- **Behaviour wanted:** `posterTimeMs(project, clips)` picks the output time of the first zoom's middle when there is one, else the first click after 1.5 s, else the first marker, else 25 % into the output, never inside a removed span. The home card, the export dialog's thumbnail and `thumbnail.png` use that frame. A **Set poster frame** action (Editor group, no shortcut; ⌘K and the stage toolbar's aspect menu neighbour) stores the current output time as `config.posterMs` (the one new project field, optional); the automatic pick is used while it is unset. The Story strip marks the poster card with a small star chip.
- **Design:** nothing new on screen beyond the chip and the action; board `PosterFrame.html`: the projects home with three cards whose posters differ from frame zero, one marked.
- **Acceptance:** unit tests for the pick order and the removed-span rule; a project opened and saved without edits gets a poster that is not frame zero when it has a zoom.
- **Tests:** `src/core/editor/poster.test.ts`.

## S4. Feature-card share targets

- **Kind:** feature. **Where:** `src/core/editor/shareTargets.ts`, `src/core/editor/exportSettings.ts`, export engine's output size.
- **Why:** stageshow's stage sizes are what a marketing page wants.
- **Behaviour wanted:** two share targets before Custom: **Website hero** (MP4, 1100 × 620, 30 fps, high, loops) and **Feature card** (MP4 and a poster PNG, 720 × 340, 30 fps, medium). `ExportSettings` gains an optional `frame: { width, height }` that overrides the height-and-ratio size when set; the engine letterboxes the output aspect inside the frame on the background (padding honours the Look). The estimate uses the frame's pixels. The poster PNG of the card target is the S3 poster frame at the frame's size, written beside the movie.
- **Design:** two more `ShareTarget` rows with marks "Hero" and "Card"; board `ShareCards.html`: the export dialog with the Feature card row chosen and the side panel's estimate reading the frame.
- **Acceptance:** `outputSize` returns the frame; a 16:9 recording in a 720 × 340 frame is centred with equal bars; the estimate changes with the frame; unit tests.
- **Tests:** `exportSettings.test.ts`, `shareTargets.test.ts`.

## S5. Caption word budget

- **Kind:** feature. **Where:** `src/core/editor/captions.ts` (`cueDensity`, `budgetedCues`), Captions panel, Share check.
- **Why:** three to seven real strings on screen at once; more is noise.
- **Behaviour wanted:** `cueDensity(cues)` returns the cues over 7 words or over 2 lines at the current size and frame width. The Captions panel shows a line under the style controls: "Word budget · 3 cues over 7 words" with **Tighten**, which switches the cue options to a budgeted set (`maxWords 7`, `maxMs 3200`) and raises the size ratio to keep the box legible at 9:16 (`transcriptSizeRatio` 1.2 minimum). The Share checks gain *Captions over the budget* (amber) with the same Fix.
- **Design:** a helper line and a small button in the Captions section; board `CaptionBudget.html`: the panel with the line, and the stage with a one-line caption at 9:16.
- **Acceptance:** `budgetedCues` never emits a cue over 7 words; density counts match a fixture; unit tests.
- **Tests:** `captions.test.ts`.

## S6. Director recipes

- **Kind:** feature. **Where:** `src/core/editor/director.ts` (`Recipe`, `recipeFrom`, `applyRecipe`), `src/main/director.ts` (recipes folder), the ⌘K bar.
- **Why:** stageshow's scripts are reusable. A plan the Director applied is the treatment of that video; the next video wants the same one.
- **Behaviour wanted:** after Apply the summary toast gains **Save as recipe…**, which names the plan and writes it as `~/Library/Application Support/recscene/recipes/<name>.json`: the steps with times rebased as fractions of the recording (0–1) and the request text. The ⌘K bar lists recipes under a "Recipes" group; running one rebases the fractions onto the current recording and opens the plan for review (never applies silently). Recipes with ids (changeZoom, removeZoom, removeMask) are kept but skipped with a reason when the id does not exist. Settings › Advanced gets "Open recipes folder".
- **Design:** a third action on the summary card; recipe rows in ⌘K with a "Recipe" chip; board `DirectorRecipes.html`: the ⌘K bar with two recipes and a plan opened from one.
- **Acceptance:** `recipeFrom` and `applyRecipe` round-trip a plan on a recording of another length within one frame; unit tests.
- **Tests:** `director.test.ts`.

## S7. Streaming plan rows

- **Kind:** polish. **Where:** `src/main/director.ts`, `CommandMenu.tsx`.
- **Why:** Agent Elements' streaming states: a thinking shimmer and rows that arrive one by one feel faster than a spinner and a dump.
- **Behaviour wanted:** the provider call streams (Ollama `stream: true`, OpenAI `stream: true`); main forwards partial text on `director:progress`; the renderer parses complete step objects out of the partial JSON as they close and shows them with a shimmer row at the bottom until the answer ends. Apply stays disabled until the stream ends.
- **Design:** the plan rows as today; the last row is a `text-shimmer` on `surface-raised`; no board, the Director board covers it.
- **Acceptance:** `parsePartialPlan(text)` returns the closed steps of an unfinished JSON document; unit test with a truncated answer.
- **Tests:** `director.test.ts`.
