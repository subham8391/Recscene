# How simple-but-complete editors are built in 2026, and what a screen-recording editor should borrow

Research for the redesign direction, gathered 2026-12-03. Inferences are marked.

## Editing metaphors
- **Descript**: the transcript is the edit; a composition is scenes with their own layers, shown as a Storyboard grid or a Timeline view; a right sidebar changes with the selected layer or scene; Underlord chat is one sidebar icon (https://help.descript.com/getting-started/scenes). Reviewers: text-first saves time; Underlord over-cuts, "Ignore" beats "Delete" so the source stays restorable (https://chasejarvis.com/blog/descript-underlord-ai/).
- **CapCut desktop**: classic multitrack; ease 9.5/10, pro use 5/10; a beginner ships a short in 30 minutes, multi-layer work feels cramped (https://atomisystems.com/screencasting/capcut-pc-review-2026-is-free-video-editing-really-worth-your-time/). CapCut Video Studio (2026) is timeline-free: brief → storyboard cards as the control layer.
- **Final Cut / iMovie**: the Magnetic Timeline removes track management (clips close gaps, connected clips ride along, a Position tool suspends magnetism) (https://support.apple.com/en-gb/guide/final-cut-pro/verb8fcfc133/mac). iMovie Storyboards: shot lists per video type; Magic Movie: a cut in one click, then a simplified shot list.
- **DaVinci Resolve Cut page**: a page for speed, controls in a toolbox under the viewer; split features confuse experienced editors (https://www.premiumbeat.com/blog/davinci-resolve-16-cut-page-review/).
- **Canva Video**: slide sequence plus a layered timeline; a quick-actions toolbar that follows the selection (https://www.canva.com/en_au/help/glow-up/).
- **Premiere**: text-based editing, Generative Extend, AI Assistant in beta.
- **Captions, Opus, VEED, Kapwing, Clipchamp**: one-tap AI presets, chat, or manual timeline; Clipchamp's Auto compose forks into "regenerate" or "Edit in timeline" (https://support.microsoft.com/clipchamp/how-to-use-video-auto-composition).
- **Screen recorders**: Screen Studio's ⌘K reaches every setting; Tella's generated zooms are ordinary zooms you move, split or delete, with Adaptive/Subtle/Moderate/Intense (https://www.tella.com/blog/best-screen-recorders-with-automatic-zooms-and-hosted-sharing). A ten-year tutorial maker: zoom-on-every-click is wrong for busy IDE work, fixing each auto zoom is the hard part (https://dev.to/dave_lee_f99c54a1688d407b/ive-been-recording-coding-tutorials-for-10-years-heres-my-comparison-of-every-macos-screen-zoom-3opf).

## Patterns worth stealing
1. Scene or segment cards with a grid and a strip view (Descript, Google Vids, CapCut Video Studio).
2. Automatic effects become ordinary editable objects, with an intensity preset (Tella, Cap).
3. Magnetic gap-free storyline with an escape hatch (Final Cut).
4. A property panel that follows the selection, with a short header of common actions and specifically labelled disclosure ("Advanced colour settings", not "More") (Canva, Figma UI3, NN/g https://www.nngroup.com/articles/progressive-disclosure/).
5. Controls under the viewer instead of a deep inspector (Resolve Cut).
6. Ignore, not delete: cuts, fillers and silences restorable in place (Descript).
7. Look presets shared with a team (Screen Studio, Canva Brand Kit).
8. First draft → regenerate or open in the timeline (Clipchamp, Kapwing).
9. Before/after preview before committing (Runway Edit Studio, Lightroom).
10. ⌘K palette to every setting and AI action; consequential actions get a confirm step (Figma, SAP).

## AI assistance inside creative tools
- **Descript Underlord**: sidebar chat per project; a checkpoint is posted before applying edits; Revert per response; ⌘Z works; a second pass diffs the change against the request (https://help.descript.com/hc/en-us/articles/36958274409357-Revert-or-rollback-changes-made-by-Underlord-beta). Users: time saved, over-cutting, credit burn.
- **Premiere AI Assistant (beta)**: a panel with a prompt bar; permission modes always ask / ask before disk or generative / never ask; one Undo reverses the whole turn, every step also in History; interleaving with human edits makes undo unpredictable (https://www.provideocoalition.com/premiere-ai-assistant/).
- **Photoshop AI Assistant**: research found users split between "do it for me" and "show me how", so both exist; tool-linking highlights the tools needed; results are editable layers (https://research.adobe.com/news/do-it-for-me-or-show-me-how-the-research-behind-photoshops-ai-assistant/). Hands-on: transparent but sometimes wrong (deleted a subject when asked to fix hair).
- **Figma prompt-to-edit**: select layers first to scope, describe the change and what to keep, review on canvas, refine in-thread; LogRocket: unintended changes, should ask first.
- **Critique**: without visible scenes a chat "can only push changes into a black box"; frame-exact work still wants a timeline.

Best practices for natural-language control of an editor (inferred): scope first; show the plan before acting with a user-chosen permission level; checkpoint before and one-step revert after each turn; results are ordinary editable objects; before/after preview for anything expensive; verify the diff against the request and report it; manual controls stay primary; do not mix AI and human edits in one undo stream unmarked; expose cost and limits; saved instructions become one-click presets.
