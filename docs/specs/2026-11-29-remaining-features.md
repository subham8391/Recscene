# Remaining features and bugs — specification (2026-11-29)

Everything the design boards or the Screen Studio research list and Recscene does not do yet, after the design-metrics audit of 2026-11-21. Numbers refer to `docs/research/screen-studio-feature-specs.md`; boards to `design/canvas/`. Each item has one GitHub issue (`Issue:` line) and lands on its own branch and PR with unit tests in `src/core` and `npm run check` green. Items marked **Blocked** wait on an open question in `docs/DECISIONS.md` and are not to be settled in code.

Order of work: bugs first, then the items in the order listed; blocked items last, after their question is answered.

---

## B1. Record with an undetermined camera leaves an empty project and no error

- **Issue:** [#45](https://github.com/subham8391/Recscene/issues/45)

- **Kind:** bug. **Where:** recording picker (`src/renderer/src/picker`, `src/main/picker.ts`, `src/main/recording.ts`).
- **Seen:** `Recording 2026-11-19 at 14.54.recscene` and `… 21.42.recscene` existed as empty folders. Pressing Record with the camera card on while macOS camera permission is "not determined" creates the project folder, the helper fails to start the camera, and the picker shows nothing.
- **Behaviour wanted:** the project folder is created only after the helper reports `started`. When `start` fails, the picker shows the helper's message in its error row (the one used for screen-permission failures), keeps the chosen settings, and the camera card shows "Camera permission needed" with a button that opens System Settings › Camera, the same as the permission cards in Settings › General. If permission is "not determined", Record first asks for it (the helper's `permissions` command with `request: true`) and starts only after a grant; a denial turns the camera card off for this session and records without it, with the status line saying "Camera off · permission denied".
- **Acceptance:** no empty `.recscene` folders after a failed start (unit test on the recording service's start path with a failing helper stub); the picker error row shows the message; denial path records screen-only.
- **Tests:** `src/core/recordingPicker.ts` state for the three permission states; main-process start ordering with a stubbed helper.

## B2. "Area" project: editor duration 17:44 while the recording is 266 s — **Not a bug**

- **Resolved 2026-11-29:** the project's first clip had been set to 0.25× speed; the transport total is the clips' output length, which is right. Issue closed.

- **Issue:** [#46](https://github.com/subham8391/Recscene/issues/46)

- **Kind:** bug. **Where:** `src/core/editor/clips.ts` (`defaultClip`, `clipOutputMs`), `src/main/recording.ts` (`durationMs` from the helper's `stopped`/`probe`), `src/core/project.ts` normalisation.
- **Seen:** `Area.recscene` has `recording.durationMs = 266200` but the editor's transport total reads 17:44 (1064 s). The clip list (`config.clips`) is empty in the file, so the default clip is derived; something derives it from a larger number (probably the screen.mov's fragmented-movie duration, or an events time) rather than `recording.durationMs`.
- **Behaviour wanted:** the editor's total is the sum of the clips' output lengths, and a missing clip list always means one clip of `recording.durationMs`. Probing on open must not override a stored `durationMs`. A recording whose `screen.mov` is longer than `durationMs` (the helper repeats the last frame) is trimmed to `durationMs`.
- **Acceptance:** opening `Area.recscene` shows 04:26.20; a unit test reproduces the 17:44 derivation and passes after the fix.

## F1. Glass Loupe zoom style (283; Main board "Zoom style")

- **Issue:** [#47](https://github.com/subham8391/Recscene/issues/47)

- **Where:** Zoom inspector, a "Zoom style" section above "Zoom position" with two option cards, Classic and Glass Loupe (board: icon + name, selected card has the accent border). Timeline label "Loupe" on loupe zooms (board). Command "Toggle zoom loupe mode" (L) and context menu "Change zoom to classic zoom / loupe zoom" through `actions.ts`. Placing a manual zoom says "Click where to place the loupe".
- **Controls:** per zoom `presentation: 'screen' | 'loupe'` (default screen); "Glass Loupe size" slider 25–75 % of the frame's shorter side (`loupeOptions.radius01`, default 0.35), shown only for loupe; the Zoom level slider applies; "Instant animation" is hidden for loupe zooms.
- **Behaviour:** a loupe zoom draws the unzoomed frame, then a disc centred on the zoom target (auto, follow-mouse or manual, moving with the same spring as a classic zoom) showing the footage magnified by the zoom level, clipped to the circle, with a 1.5 px rim highlight, an inner bevel (`bevelRatio` 0.2 of the radius, darkening towards the edge), a faint chromatic fringe at the rim (`chromaticAberration` 0.5: red and blue copies offset by up to 1 px) and an outer drop shadow. Entering or leaving the zoom scales the disc from 0 to its size over the zoom's animation time. The style of the last edited zoom is reused for new zooms. Export renders the same.
- **Stored as:** `config.zooms[].presentation`, `config.zooms[].loupeOptions { radius01, bevelRatio, chromaticAberration, hasGlassOptics }`; missing fields normalise to the defaults.
- **Implementation:** `src/core/editor/zooms.ts` (types, defaults, `loupeGeometry(zoom, frame, progress)` returning centre, radius and magnification); `src/core/editor/camera.ts` keeps the camera path; drawing in `Stage.tsx` and `exportEngine.ts` share one `drawLoupe(ctx, …)` in `src/renderer/src/editor/loupeDraw.ts`; `ZoomPanel.tsx` cards and slider; `Timeline.tsx` label; `actions.ts` ids `toggleZoomLoupe`, `setZoomPresentation:screen|loupe`.
- **Acceptance:** a loupe zoom plays and exports as a disc over the unzoomed frame; the inspector matches the Main board; L toggles the selected zoom; tests for geometry (centre clamped so the disc stays inside the frame, radius from `radius01`, size animation) and normalisation.

## F2. ProRes export (Export board "ProRes · 422 HQ · for editing")

- **Issue:** [#48](https://github.com/subham8391/Recscene/issues/48)

- **Where:** Export dialog, third Format card "ProRes — 422 HQ · for editing"; quick export inherits the saved format.
- **Controls:** format `prores` next to `mp4` and `gif`; Quality cards are disabled for ProRes (always 422 HQ); resolution and frame rate apply; file extension `.mov`.
- **Behaviour:** WebCodecs cannot encode ProRes, so the renderer streams raw frames (BGRA, one `ArrayBuffer` per frame) to the helper over a new `{"cmd":"encode","codec":"prores422hq","width","height","fps","output"}` session with `frame` messages carrying the bytes on stdin (length-prefixed), and `{"cmd":"encode-finish"}`; the helper writes them with AVAssetWriter (`AVVideoCodecType.proRes422HQ`) and muxes the mixed audio as PCM 48 kHz (not AAC) in the same step. Progress and cancel work as for MP4. The estimate line uses 220 Mbit/s at 1080p60 scaled by pixels and frame rate.
- **Stored as:** `ExportSettings.format: 'mp4' | 'gif' | 'prores'`.
- **Implementation:** `native/RecsceneCapture/Sources/Export.swift` (new), protocol in the helper README; `src/main/capture.ts` encode session; `src/renderer/src/editor/exportEngine.ts` branch that sends frames instead of `VideoEncoder`; `src/core/editor/exportSettings.ts` format, estimate, extension; `ExportDialog.tsx` card.
- **Acceptance:** exporting a 10 s project to ProRes yields a `.mov` that `probe` reports with the right duration and that QuickTime plays; tests for the estimate and the settings normalisation; a helper round-trip test script in `scripts/` encodes 30 generated frames.

## F3. Typing-detected card wording (92; Clips board)

- **Issue:** [#49](https://github.com/subham8391/Recscene/issues/49)

- **Where:** Clip inspector when the selected clip contains an unresolved typing group.
- **Board:** one card per group: dot + "Typing detected · 00:12.0 – 00:18.4", note "6.4 s of continuous typing. Speed this part up to 3× and keep the rest at 1×?", buttons "Speed up 3×" (accent) and "Ignore" (ghost). The speed is the remembered preferred speed (default 3, range 1.5–8 in 0.5 steps) with a small "Change speed…" disclosure that reveals the slider. When several groups exist, a last ghost button "Apply all suggestions" (⌘↩).
- **Behaviour:** unchanged logic (`typingGroups`, `applyTypingSuggestion`); "Ignore" resolves without a speed change. Keyboard-icon markers on the Clips track at each group (board shows "3× typing" chips once applied).
- **Implementation:** `ClipPanel.tsx` card markup, `useEditorPrefs` `typingPreferredSpeed`; `Timeline.tsx` markers; `time.ts` for the range label.
- **Acceptance:** the card matches the Clips board in the design audit (`compare.mjs` shows no wording differences); tests for the range and duration labels.

## F4. Beam cut mode (83; Main board timeline toolbar)

- **Issue:** [#50](https://github.com/subham8391/Recscene/issues/50)

- **Where:** the scissors tool in the timeline toolbar (added 2026-11-21 as "split at playhead"); holding ⌥ gives a temporary cut mode.
- **Behaviour:** clicking the scissors toggles split mode (`aria-pressed`, accent-soft background like the pointer tool). In split mode a 1 px vertical beam in `--clip` follows the mouse over the tracks with a time bubble, the cursor is a scissors cursor (`cursor: url(scissors.svg) 8 8, crosshair`), and clicking on a clip, zoom or layout splits that item at the beam's time; parts under 100 ms are refused with the toast "Can't cut item shorter than 0.1 s". Escape or clicking the pointer tool leaves the mode. Holding ⌥ enters the mode while held.
- **Implementation:** `Timeline.tsx` mode state and beam overlay; split logic already in `clips.ts`, `zooms.ts`, `cameraLayout.ts` (`splitAt`); `actions.ts` id `toggleSplitMode` (shortcut none; C still splits at the playhead).
- **Acceptance:** split mode cuts a clip, a zoom and a layout where clicked; refusal toast for short parts; tests for the time-at-x to split mapping with the virtual view.

## F5. WebM export (FEATURES "WebM is still open")

- **Issue:** [#51](https://github.com/subham8391/Recscene/issues/51)

- **Where:** Export dialog Format cards: MP4, GIF, WebM, ProRes (two rows of two when four).
- **Behaviour:** VP9 through WebCodecs (`codec: 'vp09.00.10.08'`) with Opus audio (`AudioEncoder`, 48 kHz) muxed by `webm-muxer` in the renderer; no helper step. Quality maps to VP9 bitrates (web 4, medium 8, high 16 Mbit/s at 1080p, scaled by pixels). Extension `.webm`.
- **Stored as:** `ExportSettings.format` gains `'webm'`.
- **Implementation:** `exportEngine.ts` encoder/muxer branch; `exportSettings.ts` estimate; `ExportDialog.tsx` card; dependency `webm-muxer`.
- **Acceptance:** a WebM export plays in Chrome and `probe` reports its duration; tests for estimate and normalisation.

## F6. Seasonal snow (79)

- **Issue:** [#52](https://github.com/subham8391/Recscene/issues/52)

- **Where:** the General › "Seasonal snow" preference already exists; the effect does not.
- **Behaviour:** between 20 December and 5 January a snowflake button appears at the right of the editor title bar (tooltip "Jingle all the way"); when the preference is on, 150 flakes fall over the editor on a full-window canvas (`pointer-events: none`), starting 500 ms after the editor opens, 60 fps, paused while exporting. Never drawn on the stage canvas or in exports. Clicking the button toggles the preference.
- **Implementation:** `src/core/snow.ts` (`inSeason(date)`, flake simulation step) with tests; `src/renderer/src/editor/Snow.tsx`; title bar button.
- **Acceptance:** with the system clock in season the button and flakes show; out of season neither does; exports are unaffected.

## F7. Send feedback (258)

- **Issue:** [#53](https://github.com/subham8391/Recscene/issues/53)

- **Where:** Help menu "Send Feedback…", ⌘K "Send feedback", Settings › Advanced row "Feedback" with a button "Email the team…".
- **Behaviour:** opens the default mail client with `mailto:` to the support address from `.env` (`MAIN_VITE_SUPPORT_EMAIL`, default `support@recscene.app`), subject "Recscene feedback", body prefilled with app version, macOS version and chip, and a blank line for the message. No network call of its own. If no address is configured the row says so.
- **Implementation:** `src/main/menu.ts`, `actions.ts`, `Settings.tsx` Advanced tab; body builder in `src/core/feedback.ts` with a test.

## F8. Log files and debug windows (265–266)

- **Issue:** [#54](https://github.com/subham8391/Recscene/issues/54)

- **Where:** Settings › Advanced. "Log level" already exists; add "Open log folder" and a "Developer" card with "Debug exports" and "Debug video frame info" toggles.
- **Behaviour:** main and renderer log lines (the existing logger) are written to `~/Library/Logs/Recscene/recscene.log`, rotated at 5 MB with two backups; "Log level" filters them. "Debug exports" opens a window during export showing frame index, render and encode time per frame and the encoder queue length; "Debug video frame info" overlays the stage with the current source time, frame number, zoom and playback rate. Both default off and are included in the diagnostics report.
- **Implementation:** `src/main/log.ts` (file sink, rotation, test on rotation logic in `src/core/logRotation.ts`), `Settings.tsx`, `Stage.tsx` overlay, `ExportDialog.tsx` debug window via a `BrowserWindow`.

## F9. Masked content shift detection (197)

- **Issue:** [#55](https://github.com/subham8391/Recscene/issues/55)

- **Where:** Settings › Editing toggle "Masked content shift detection (experimental)" (`detectMaskedContentShift`, default off); Mask inspector card "Detect masked content shift" (Masks board) that mirrors it per mask.
- **Behaviour:** when on, for each mask the editor samples the frames inside the mask's time range at 2 fps (decoded at 1/4 size), computes the mean absolute difference of the region between consecutive samples, and when it exceeds 12 % flags the mask: an amber "Data may be visible" chip on the mask track item and a note in the inspector with "Jump to" the first flagged time. Runs in a web worker after edits, cancelled on the next edit. Never changes the mask.
- **Implementation:** `src/core/editor/maskShift.ts` (`regionDifference`, `shiftFlags(samples, threshold)`) with tests; worker in `src/renderer/src/editor/maskShiftWorker.ts`; `MaskPanel.tsx`, `Timeline.tsx` chip.

## F10. Per-app system audio (18) and the system-audio gate (94)

- **Issue:** [#56](https://github.com/subham8391/Recscene/issues/56)

- **Where:** picker System audio card menu: "All apps", "Selected apps…" (opens a list of running apps with checkboxes), "Off".
- **Behaviour:** the helper's `start` takes `audioProcessIds` (empty = all); ScreenCaptureKit's content filter records only those apps' audio. Chosen bundle ids are remembered for the next recording. In the editor the clip's "System audio" slider (added 2026-11-21) shows only when `recording.hasSystemAudio` is true; the recording gains that flag from the helper's `stopped` event.
- **Implementation:** `Recorder.swift` filter, protocol field; `src/core/recordingPicker.ts` state and tests; `Picker.tsx` app list; `ClipPanel.tsx` gate; `project.ts` `recording.hasSystemAudio`.

## F11. Face tracking (Camera board; 287's `enableFaceTracking`)

- **Issue:** [#57](https://github.com/subham8391/Recscene/issues/57)

- **Where:** Camera inspector card toggle "Face tracking — Centres the picture on your face. Done locally."
- **Behaviour:** when on, the helper runs Vision face detection (`VNDetectFaceRectanglesRequest`) on `camera.mov` at 5 fps once after recording (or on first use), writes `camera-faces.json` (time, normalised rect) into the bundle, and the editor's camera crop follows the smoothed face centre (spring, 400 ms) with 15 % headroom, inside the camera's aspect. Off keeps the centre crop. Export uses the same path.
- **Implementation:** `native` `faces` command; `src/core/editor/faceTrack.ts` (`faceCrop(samples, timeMs, aspect)`) with tests; `cameraLayout.ts` crop input; `CameraPanel.tsx` toggle; stored as `config.camera.enableFaceTracking`.

## F12. Podcast audio mode (291; Audio board "Podcast · Beta")

- **Issue:** [#58](https://github.com/subham8391/Recscene/issues/58)

- **Where:** Audio inspector microphone modes gain "Podcast (Beta) — Gives your voice the depth and clarity of a studio recording. Experimental."
- **Behaviour:** without the competitor's ML models, Podcast is a DSP chain in Web Audio used for preview and export: high-pass 80 Hz, de-esser (band 5–9 kHz, −6 dB when over threshold), three-band compression (lows 2:1, mids 3:1, highs 2.5:1), presence shelf +2 dB at 3 kHz, loudness normalised to −16 LUFS. A note under the option says "Processed on this Mac with filters, not an AI model." Changing the mode re-renders the preview chain without a project task.
- **Implementation:** `src/core/editor/audioModes.ts` chain description (tests on parameters), `src/renderer/src/editor/micChain.ts`; `AudioPanel.tsx` option. Stored as `config.microphoneMode: 'podcast'`.

## F13. Enhance panel (Enhance board; 284, 287 LUT studio, 289–290 fillers)

- **Issue:** [#59](https://github.com/subham8391/Recscene/issues/59)

- **Where:** a new rail section "Enhance" (key 7 on the board, after Audio; Animation stays last) with the board's cards.
- **Cards and behaviour:**
  - **Clarity (284).** Toggle "Screen super-resolution — sharpens UI text when the recording is smaller than the export" with a strength readout. Without Anime4K on a 2D canvas, the pass is an unsharp mask applied to the screen layer only when it is drawn at more than 1.02 device pixels per footage pixel, strength 0 → 1 between 1.02× and 1.2×, reduced by motion (zero at 8 px/frame), skipped under 0.2. Preview applies it at high quality only; export always. Stored as `config.clarity: boolean` (default on).
  - **Loupe zoom.** Links to F1: "Loupe size" and "Magnification" edit the selected loupe zoom's `radius01` and zoom level.
  - **Camera looks and LUT studio (287).** The existing twelve looks plus "Import .cube LUT…" (parses a 3D `.cube` file into the look list, copied into the bundle as `luts/<name>.cube`, applied through the existing colour pipeline as a 3D lookup) and "Open LUT studio" (a dialog with Preset name, Warmth, Background pop, Contrast, Colour intensity that writes a `.cube` into the presets folder). Errors: "Failed to parse LUT", "a LUT needs at least 2 texels per edge".
  - **Camera cutout, Face tracking, Hide during silence, Camera delay** mirror the Camera panel (F14, F11, existing).
  - **Fillers and pauses (289–290).** Summary "14 fillers · 6 long pauses found · English", level segment Light / Standard / Aggressive (Light: um, uh; Standard adds like, you know; Aggressive adds repeated words and pauses over 1.5 s), buttons "Remove all (14 + 6)" and "Review one by one" (opens the transcript editor filtered to fillers). Uses `detectFillers`, `longPauses`, `cutRanges`.
  - **Voiceover.** Record voice-over (existing) and the AI voice-over entry (F18, shown disabled until decided), "Duck original audio under voiceover — lowers mic and system audio by 70 % while a voiceover plays" (`config.duckUnderVoiceOver`, applied in preview mix and export).
- **Implementation:** `EnhancePanel.tsx`, `src/core/editor/clarity.ts` (strength function, tests), `src/core/editor/lut.ts` (`.cube` parser and 3D lookup with tests), `src/core/editor/lutStudio.ts` (slider → cube), ducking in `exportEngine.ts` and the preview mixer.

## F14. Camera cutout (285; Camera board "Cutout")

- **Issue:** [#60](https://github.com/subham8391/Recscene/issues/60)

- **Where:** Camera inspector default layout cards gain "Cutout"; Layouts track "+ Layout" menu gains "Camera cutout"; layout settings: Camera position (left, centre, right along the bottom edge), Camera size 20–100 %, Make smaller during zoom, Size during zoom 25–100 %, Edge softness 0–100 %, Edge inset 0–8 px (shared by every cutout layout).
- **Behaviour:** the helper runs Vision person segmentation (`VNGeneratePersonSegmentationRequest`, quality `.balanced`) over `camera.mov` as a project task "Preparing camera cutout" and writes `camera-matte.mov` (grey alpha, same timing). The editor composites the camera frame through the matte at the chosen position and size over the screen; edge softness blurs the matte edge, inset erodes it. Export waits for the task ("Wait for project tasks to finish (camera cutout), then try again."). Adding a camera layout when the webcam is hidden asks "Webcam is disabled in your project, do you want to enable it?". Apple silicon only; on Intel the card shows "Needs Apple silicon".
- **Stored as:** `config.camera.defaultLayout.type = 'cutout'` or `config.layouts[].type = 'cutout'`, `cutoutCamera { positionX01, sizeRatio01, zoomedScale }`, `config.camera.background { edgeFalloff01, edgeInsetPx }`.
- **Implementation:** `native` `matte` command (new `Matte.swift`); `src/main/tasks.ts` project tasks with progress events; `cameraLayout.ts` cutout placement (tests); `Stage.tsx` and `exportEngine.ts` matte compositing; `CameraPanel.tsx`.

## F15. Record an iPhone or iPad (6) with device audio (19, 216, 95)

- **Issue:** [#61](https://github.com/subham8391/Recscene/issues/61)

- **Where:** picker source "Device" (already drawn) lists USB-connected iOS/iPadOS devices; empty states "No USB-connected iPhone or iPad" with the steps "Connect by cable, tap Trust, unlock". Editor: device frame defaults to the matching iPhone/iPad mockup; Audio inspector "External device audio" mute and volume; clip inspector "External device" slider.
- **Behaviour:** the helper enables CoreMediaIO's screen-capture devices (`kCMIOHardwarePropertyAllowScreenCaptureDevices`) and records the device as an AVCaptureDevice (muxed video + audio) to `screen.mov` and `device.m4a`; needs camera permission ("Recscene needs camera permission to record a connected device"). No clicks, cursor or keys are recorded, so no automatic zooms. Errors: "Device not found — make sure it is still connected", "Reconnect your device".
- **Stored as:** `recording.device = { name, model }`, `recording.deviceAudio = 'device.m4a'`, `config.muteExternalDeviceAudio`, `config.clips[].externalDeviceAudioVolume`.
- **Implementation:** `native` `devices` command and `start` target `{kind:'device', id}`; `recordingPicker.ts` state (tests); `Picker.tsx`; `AudioPanel.tsx`, `ClipPanel.tsx`; the export mixer adds the device track.

## F16. Local Whisper transcription (205)

- **Issue:** [#62](https://github.com/subham8391/Recscene/issues/62)

- **Where:** Captions inspector "Transcript" segment: Local Whisper | Apple Speech (the board's order); Whisper options: Model (Base 142 MB, Small 466 MB, Medium 1.5 GB with the board's descriptions), Language, Prompt.
- **Behaviour:** whisper.cpp built into the helper (Metal) with models downloaded on first use into `~/Library/Application Support/Recscene/models/` with a progress row; transcription runs as a project task on the microphone track and produces the same `Transcript` shape as Apple Speech, so captions and the transcript editor are unchanged. Toast "Transcript is being generated. You can still edit your project while it's being generated." Offline after the model exists. Decides Q2 in favour of on-device, which DECISIONS.md already leans to; the issue records that.
- **Implementation:** `native` `transcribe-whisper` command (whisper.cpp as a Swift package dependency), model download in `src/main/models.ts`, `CaptionsPanel.tsx` options; `src/core/editor/captions.ts` normalises Whisper's segments (tests).

## F17. Account licence cards (273–282; Account board) — **Blocked on Q1**

- **Issue:** [#63](https://github.com/subham8391/Recscene/issues/63)

- **Where:** Settings › Account: Licence card (Signed in as, Product, Updates until, Key with Copy, Dashboard / Subscription / Orders and invoices), Product or team card, Devices card (built), and the Trial / Expired / Refunded banners with "Buy a licence", "Renew with discount".
- **Behaviour:** as drawn, once the licensing model (one-time with a year of updates versus subscription), prices, trial length and the watermark rule are decided. Entitlement comes from a `licences` table in Supabase keyed by the account, with the device seats already built.
- **Not to be built before Q1 is answered.** The issue holds the board and the questions.

## F18. AI voice-overs (292; Enhance board "Voiceover") — **Blocked: provider**

- **Issue:** [#64](https://github.com/subham8391/Recscene/issues/64)

- **Where:** Voiceovers track "AI Voiceover…", the Enhance board's Voice picker (Nova, Atlas, Mira, "Clone my voice…"), "Generate", note "Generated online. Only the text leaves your Mac."
- **Behaviour:** text to speech through a provider chosen by the user (the board shows "Open Settings, paste your API key and press Save", so the key is the user's own); generated audio is cached and copied into the bundle as a voice-over with the existing attach modes.
- **Open:** which provider (the competitor uses Speechify), whether Recscene pays or the user brings a key, and the privacy wording. Build after that decision; the track and item model already exist.

## F19. Analytics (256) — **Blocked: decision**

- **Issue:** [#65](https://github.com/subham8391/Recscene/issues/65)

- **Where:** Settings › General has the flag; nothing is sent.
- **Open:** whether Recscene collects usage events at all, and with which service, before any sending code exists. Default stays off and opt-in. If decided: events for recording started/stopped, export format and duration, feature use counts; no project content, no file names.

## F20. Automatic updates (259–262) — **Blocked on Q4**

- **Issue:** [#66](https://github.com/subham8391/Recscene/issues/66)

- **Where:** Settings › Account › Updates (Check for updates…, Beta updates) exists without a feed.
- **Behaviour when unblocked:** `electron-updater` against a GitHub Releases feed with signed and notarised builds; states "Checking…", "You are up to date", "Downloading…", "Ready to install" (Install now / Install on next launch); beta channel when the flag is on. Needs the signing identity (Q4) and a release workflow first.
