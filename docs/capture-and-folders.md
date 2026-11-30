> Superseded by [Assets as individual Spatial items](asset-items.md). This document records the earlier combined-memory prototype, not the current format.

> Current demo mode: all external AI calls are paused. See [the narrative workflow](story-workflow.md).
> Questions use saved fallbacks; original uploads continue, but transcription jobs wait for later AI integration.

# Combined capture and stage folders (A/B)

Product vocabulary: **Asset → Fragment → Plot**. A Fragment is a group of Assets
with an adopted AI summary Document. Fragment/Document/Plot creation remains the
next stage; A/B implements original capture and interview folders.

## One canvas

Assets, Development, and Editing now use the same Spatial canvas. Each stage
places folders on an initial grid from `folders`; each folder has a stable ID
and step order. Folder positions are freely draggable and persist across refresh
and desktop sessions. The folder drawer controls which folders are shown on the
board, without changing the interview sequence or deleting their contents. The selected stage is a per-user/project local view preference,
so delayed shared-board saves cannot navigate another participant. A/B renders combined Assets inside Assets folders or loose around
the grid. Drag a card out of its folder to leave it loose; drop it into another
folder to organize it. Double-click a combined card to review all attachments,
notes and the existing per-recording transcript editor. Legacy blue artwork cards and phase legends are no longer rendered or offered
in the add menu. Their contents appear in the matching current stage folders;
old prompt records remain only as compatibility references for saved snapshots.
These source materials are not converted to Fragments or Plots.

## Data and compatibility boundary

- `folders`: project, stage, stable step key, title, interview order, optional
  canvas x/y, board visibility and optimistic layout version.
- `interview_prompts`: one persisted question per interview folder; first write
  wins. `source` distinguishes OpenRouter from a prepared fallback.
- `interview_progress`: each participant's current folder, independent of the
  desktop's active phase. Advance one folder at a time; revisit previous folders.
- `capture_assets`: the new user-facing Asset, immutable submitted note, original
  prompt, expected attachment count, current folder, placement and CAS version.
- `capture_media`: ordered attachment identity linking a combined Asset to its
  original P1 `assets` record. P1 `assets`/`asset_files` and P3 transcript revisions
  serve as the media adapter in this additive migration. No original files move. Future Fragment membership must reference
  `capture_assets`, not the legacy per-file `assets` adapter.

This boundary intentionally avoids renaming the P1 tables while their upload,
worker and transcript RPCs are in service. Note revisions and migration of old
single-media cards into combined cards are future steps, not inferred from
proximity, old stacks, or old `display: document` presentation flags.

## Capture durability

Notes and finished recordings/original photos are saved to IndexedDB as one
project-and-user-scoped draft. Stopping a recording automatically submits the current photo/voice/notes group
without confirmation. Selecting photos also submits automatically, keeping a multi-photo selection
and any current notes together. Note-only drafts retain a secondary Save action; Save & next submits before advancing. Saving freezes a submission ID and content;
attachment IDs survive refresh/retry. Each attachment uploads independently;
only verified originals can be linked. The full local submission stays until
all attachments are linked. Partial progress is visible on desktop. Returning
online or reopening the phone retries pending submissions. Old P1 outbox items
are also retried. Active recording before Stop is not crash-recoverable.

Question text is cached with an open draft for offline continuation. Navigating
to another interview folder requires a server acknowledgement. Submitted notes
are distinct from audio transcript revisions; late AI cannot overwrite them.
Desktop layout updates use a version check and restore server state on conflict.

## Running and verification

`npm run dev:mobile` applies migration `202610150019`, starts the local stack,
and prints the HTTPS phone URL. Sign in to the same project on both devices.
`OPENROUTER_INTERVIEW_MODEL` selects the configured question model; credentials
stay server-side. Project AI consent applies to question generation. A prepared
question is persisted when AI is disabled/unavailable. Listen to question uses
the browser's speech synthesis, subject to device voice availability.

Run `npm run test:ab`, the existing P0–P3 tests, `npm run lint`, and a production
build. A/B checks retries, stable prompts, ordered progress, partial attachment
linking, ownership, and placement conflicts. Browser acceptance must cover a
combined note/photo/voice draft, refresh, partial upload failure, retry, desktop
review and three phases on the same canvas. Real iPhone permissions and
background/lock-screen recording require separate device validation.

The existing P0 export/import is a **legacy whiteboard backup**, not a complete
export of the new capture/folder tables. Use database and private Storage backups
for those records until a versioned project-wide export is implemented.

## Local acceptance, 2026-10-15

- P0, P1, P2, P3 and A/B database checks passed; A/B includes authenticated RLS,
  ownership, immutable retry input, verified-only attachment linking and stale
  placement rejection. Type checking and the isolated production build passed.
- Chromium: original photo + MediaRecorder synthetic audio + notes recovered
  together after a draft refresh; desktop showed one combined card and decoded
  the original recording (1.04 seconds).
- Injected a Storage upload failure: desktop displayed 1/2 attachments; pending
  data survived phone refresh; retry completed 2/2 with one card, not duplicates.
- Next-folder progress and the same question survived refresh. All three stages
  reused the same canvas element; rapid stage switching restored the selected
  view. Actual mouse drag coordinates matched exactly after refresh; dragging
  back into a folder preserved membership and source playback.
- Mobile viewport checked at 390×844, without horizontal overflow. Synthetic
  fixtures remain clearly labelled in the local demo project. This does not
  constitute real-device microphone or lock-screen acceptance.

## Phone interface

Run `npm run test:folders` for folder placement, visibility, permission and
legacy-content compatibility checks.

The phone reuses the original `MobileView`: serif question, generous whitespace,
black circular recording button and outlined photo button. The question is 34px,
recording target 112px, photo target 64px; notes remain collapsed. The phone no
longer mounts the desktop board boundary or its floating status overlay.


## Theme folders

Assets start in two columns. `src/domain/capture/themes.json` defines reusable
interview themes and descriptions; Subplot is one reusable template. Drag a theme
from the library to create an independent folder, or use its Add button. Moving a
folder saves its own coordinates. Empty ejects its retained cards directly onto the
board with a short shell recoil, without opening a preview or moving the camera,
keeping stacks intact. Opening a folder gently pushes nearby objects aside, just
like opening a stack; closing it releases those visual offsets. Delete waits for Empty and its successful save before
removing the shell. A rejected save leaves the folder in place.

Migration `202610160032_theme_folders.sql` adds theme instances and tombstones for
removed folders so upload receipts and prompts keep their references. Seeds run
only on an uninitialized Assets board; deletion is not undone by refresh. Existing
boards are not reset. The server rejects deletion until all displayed items have
been moved out, and rejects filing into a deleted folder.

Theme descriptions enter the question prompt for projects with AI enabled and
`OPENROUTER_API_KEY` plus `OPENROUTER_INTERVIEW_MODEL` configured. Without that
configuration, or if generation fails, a prepared question is used. Guest and
project demos do not call the provider.
