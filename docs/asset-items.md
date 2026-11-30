# Assets as individual Spatial items

Current implementation, 15 October 2026. This replaces the combined-memory prototype and legacy whiteboard adapter.

## Product boundary

- One photo → one Spatial image item and its existing shared image presentation.
- One recording → one Fabula voice control on the canvas: play/pause, seek, elapsed/total time, and 1×/1.5×/2× playback. No transcript or generated waveform.
- One written capture → one protected text item. Editable canvas notes use Spatial's existing text surfaces.
- A phone submission groups uploads for reliable retry only. It does not create a combined photo/voice/text card.
- Asset stacking into Fragments and transcription UX belong to the next stage. The existing backend revision/lease protections remain available for that work.

## Data and protection

`spatial_boards` stores schema version 2 with native `items`. The application no longer reads `placedCards`, `stickyNotes`, or `imageStickers`, creates hidden prompt cards, or imports old backups. The legacy import commands and `board_items`/`legacy_imports` tables are removed. Earlier migration files remain chronological history; their legacy schema is retired by migration 024.

`capture_assets` is the durable submission envelope. `capture_media` links its original files. The adapter renders one stable `capture:<capture-id>:<asset-id>` node per file, plus a `:note` node for written content. Pending and verified media use the same asset ID. `capture_item_layouts` stores each item's independent folder/position/version. Moves never rewrite original files, captured text, sibling layout or upload replay parameters. The server checks project membership, editor permission, source membership, folder membership and expected versions.

Desktop edits use versioned commands with idempotent receipts, local drafts and explicit conflict handling. The existing project socket authorization and notification/polling paths remain. Original media stays in private immutable Storage. Phone drafts, including all blobs, stay in the capture outbox until every attachment is verified and linked.

`queue_audio_transcription` no longer creates jobs on upload. The explicit transcription backend still enforces leases, retries, immutable revisions and human-edit protection. It no longer writes transcript text into a raw canvas item. The Assets library exposes original media and project sharing, with no transcription controls.

## Local reset

The user explicitly authorized only the local Docker Supabase database and Fabula browser storage. Local Supabase was reset and a fresh empty demo project was seeded. After browser-test cleanup, verified counts were one project, zero captures, zero assets, zero Storage objects; both legacy tables were absent. No remote database was reset.

The local `.env.local` epoch enables a one-time reset before auth/outbox hooks mount. Only Fabula-prefixed preferences/drafts, this origin's Supabase session and the two Fabula upload databases are cleared. Unrelated storage is retained. The epoch is supplied only for a loopback Supabase upstream. Existing browser tabs must reload; if an old tab holds IndexedDB open, the UI requests closing that tab and reloading. This was validated in Chrome with synthetic stale caches; it is not a claim that already-open physical devices were remotely cleared.

## Validation

- TypeScript check and production build passed (`FABULA_DIST_DIR=.next/final-check npm run build`).
- 29 Spatial geometry and motion tests passed.
- Native serialization, independent item projection, original-upload protection, project isolation, capture/folder checks, explicit transcription protections and Socket.IO authorization passed.
- Production Chrome at 1440×960 and 390×844 passed 30 assertions, with zero runtime or console errors. Checks include scoped cache reset, auth, inline notes/reload, document presentation, separate photo/voice/text items, same-node image open/close, protected originals, voice playback/pause/seek/speed, remote item layout, actual pointer dragging, second desktop tab, narrow viewport and reduced motion.
- The same browser run captured text, uploaded a photo, and recorded/uploaded fake-microphone audio through the real mobile workflow; originals were verified and no transcription job was created. Browser fixtures were deleted afterward.
- Reports and synthetic screenshots are in ignored `output/playwright/asset-items-validation.json`, `asset-items-desktop.png`, `asset-image-preview.png`, `asset-image-mobile.png` and `asset-phone-capture.png`.

Physical iPhone Safari/background recording was not tested in this run. No deployment was made. Export board layout contains editable Spatial layout/content only; it is not a complete original-media archive.

## Synthetic demo seed

`node scripts/seed-demo-assets.mjs` imports `fixtures/demo/chen-yuanzhou/manifest.json` into the existing local **Fabula Demo Project** using its demo account. The pack contains 13 independent items: five generated photos, five fictional notes, and three synthesized Chinese voice notes. It uses no generation API, rejects non-loopback Supabase, stores media through the protected upload flow, and disables demo transcription. Stable capture IDs make retries safe without deleting originals or resetting layouts. The script downloads and hashes every stored original and checks the capture count, linked assets and absence of transcription jobs. Source speech scripts are fixture authoring material, never imported as transcripts.

## Legacy code removal

The unused in-memory `/api/uploads` routes, Gemini question/photo endpoints, retired synchronous transcription endpoint, and old card catalog have been removed. The active authenticated folder-question route and protected Supabase upload flow remain. The media uploader accepts image/audio only; written captures use `create_capture`. Unused Konva, React-Konva, DnD Kit, Gemini SDK and use-image dependencies and the canvas webpack workaround are removed. Historical database migrations remain intact so local resets still replay correctly.
