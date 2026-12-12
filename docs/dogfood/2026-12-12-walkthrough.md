# Dogfood · 2026-12-12 · the first real walkthrough

A real recording through the helper, taken through the new flow (purpose → opening summary → Story → captions → checks → export), to see what breaks before anyone else does. Setup: the dev app, driven from the terminal over its debugging port; the Mac's output was muted and Claude ran full screen on the current Space, which turned out to matter.

## What was recorded

- Source: the Recscene window itself (1280×800 points, 2560×1600 pixels), 62 s, purpose **Walkthrough**, mic on, no camera.
- On camera: home → All projects → the Area project → Zooms and Captions areas → Story/Tracks → ⌘K with a sentence typed → Export dialog.
- Clicks and the cursor were not recorded: the walkthrough was driven through the page, not the mouse, so `events.json` has 0 clicks and 1 cursor sample. The auto zooms therefore had nothing to follow (0 zooms).

## What worked

- Window capture of a window on another Space, once the helper listed it (see fixes).
- The purpose carried through: layout `both`, captions on, YouTube preselected in Export with its 1080p 60 settings and a 169 MB · 3 min estimate.
- Opening summary "Made it a scene. captions on." with Review and Undo all; the Story strip with the ★ Poster chip.
- Local Whisper from the Captions panel; the checks section found "4 captions over the 7-word budget", Tighten fixed it in one edit and the heading went to "all clear"; the fix toast appeared.
- Save (⌘S), reopening the project, the new Dock icon and brand row.
- Export to file with the YouTube target: H.264 1620×1080 at 60 fps, 62 s, AAC audio, 32 MB, "Export completed · Show in Finder" at the end. The file is in `~/Movies/Recscene/Walkthrough 2026-12-12.mp4`.
- After the Whisper fix, Re-generate on the same track gives 0 cues and the scene title falls back to "Scene 1".

## What broke, and what was done

1. **A window on another Space could not be recorded** (`target-not-found`): the helper listed on-screen windows only. Fixed in PR 105: every ordinary window is listed with `onScreen`, the picker sorts visible ones first.
2. **Whisper invented a dialogue from silence.** The output was muted, so the spoken narration never reached the mic (mean −73.8 dB) and Whisper base returned 59 words ("No helping them now…") that became captions, the scene title "(soft music)- No helpi…" and a check. Fixed in PR 106: an RMS gate at −60 dBFS, a no-speech filter, and annotations dropped even when split across one-word segments.
3. **Export to file needs the native save dialog**, which a scripted run cannot reach. A development-only `RECSCENE_EXPORT_DIR` saves there without the dialog (PR 107).

## Follow-ups, done the same day

- The Walkthrough purpose promised captions but left the person to press Generate: a fresh recording whose configuration shows captions now starts the local transcript on open, when the model is already on the Mac (PR 111).
- The widget's Cancel and Restart confirms were app-modal and invisible from another Space: the widget asks inline now (PR 110).
- Nothing said the mic track was silent: the checks say "The microphone recorded silence" and the Captions panel explains an empty transcript (PR 108).
- The size estimate was about five times too high for a still screen: it starts at 40 % of the target and learns this Mac's share from every finished export (PR 109). The time estimate still assumes an idle machine.

## Still open

- A real mouse walkthrough (clicks, cursor, auto zooms) is still to be done by hand; this one exercised everything except the input side.
