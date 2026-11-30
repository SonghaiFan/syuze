# Reusable board objects

## Identity and ownership

A Capture is an upload envelope. An Asset is one note, image or voice recording
inside that envelope, identified by `captureId + itemKey`. Existing canvas IDs
(`capture:<captureId>:<itemKey>`) remain stable. Video is reserved in the card
model; capture/storage do not yet support video.

`capture/assets.ts` normalizes capture items; `story/ownership.ts` owns Fragment
membership and conversion eligibility. Both the signed-in board and GuestWorkspace
use it. Root stacks remain ordinary stacks. Only stacks containing at least two
originals, all filed in one Assets folder, become Fragments on entry to Development.
An existing Fragment is reused; its position and user documents are not reset.

One Asset belongs to at most one Fragment. Historical revisions reserve their
originals too: changing or adopting a document version does not release ownership.
There is no implicit transfer/delete operation. Two different items in one Capture
can belong to different Fragments. Migration `202610160030_fragment_asset_ownership.sql`
guards new writes under the project's transaction lock. This greenfield change does
not backfill historical ownership. Apply through the normal migration workflow;
rollback-only tests do not install the migration.

Development cells contain Fragments; Editing cells contain Plots. A Plot records
its originating Development cell and immutable Fragment revision references.
`board/containers.ts` defines the three container kinds and their membership.

Desktop and phone notes share a Note Asset (`captureId:note`) and the native sticky
surface with inline editing. Desktop creation lives in the bottom-right Add control;
background double-click, paste and text drop do not create notes. `note_assets`
stores editable text and presentation separately from the immutable phone upload
receipt. Versioned writes and persisted command receipts recover uncertain saves.
Fragment revisions snapshot the current text; subsequent edits do not rewrite them.
This is a greenfield model: no legacy sticky migration or compatibility adapter.

## Component composition

| Component | Responsibility |
| --- | --- |
| `spatial/board-panels.js` | Search, layers and phase panel presentation; callbacks for board actions |
| `spatial/context-menu.js` | Context menu rendering, positioning and dismissal |
| `spatial/camera-layout.js` | Pure board/phase framing and item centring calculations |
| `spatial/card-model.js` | Shared AssetCard / DocumentCard projections |
| `spatial/asset-card.js` | Note, image and voice content reused in canvas and Sources |
| `spatial/document-card.js` | One retained document surface |
| `spatial/document-body.js` | Literal Fragment text; Markdown for Plot/working documents |
| `spatial/folder-container.js` | Folder content and layout; stage cells share the same shell |
| `spatial/card-content.js` | Dispatch content into the existing canvas item shell |
| `story/references.ts` | Resolve exact source snapshots without substituting current revisions |
| `spatial/document-source-fan.js` | Attachment fan using shared card content and native geometry |
| `spatial/asset-preview.js` | Retained-node image/note/voice and saved-document preview |
| `spatial/story-document.js` | Shared editing, draft, history and source controls |

Fragment = plain-text document + Asset attachment pile.
Plot = Markdown document + saved Fragment document pile.
The saved Fragment can open its own attachments, but is read-only. Legacy document
bodies are not rewritten; any Markdown syntax in an old Fragment remains literal
text until explicitly edited.

Attachment piles reuse stack geometry but cannot be unstacked or reassigned like
ordinary stacks. Canvas projections never write attachment cards back as originals
or independent stories. Saved source references carry revision IDs through previews.

## Motion and maintained code

The canvas runtime is a maintained fork, not the output of a patch generator.
Edit the modules in `src/spatial` directly. `mount.js` wires interactions and state;
shared icon/DOM helpers live in `dom.js`, snapping geometry in `alignment.js`,
and camera geometry in `camera-layout.js`. Panels and context menus own their DOM
and local presentation state; selection, phase navigation, persistence and motion
remain explicit runtime callbacks.
Retain item shells, IDs, camera behavior, spring parameters, folder hinges and filing motion.
Folder and source fans share `folderFanLayout`; the Editing side hinge is retained.

`python3 scripts/port-spatial.py path/to/whie-board` stages a separate upstream
snapshot for manual comparison. It never overwrites runtime modules or tests.
See the README's Canvas maintenance section for the import workflow.

## Checks

- `npm run lint`, `npm run build`, `npm run test:i18n`
- `npm run test:capture-board`, `npm run test:spatial-import`
- `npm run test:guest-demo`, `npm run test:board-style`, `npm run test:spatial`
- Local DB, after migration: `node scripts/check-p1.mjs --ownership`, plus
  `--notes`, `--story`, `--spatial-story` and `--development` (all rollback-only fixtures)
- Chromium: Fragment and Plot open/close; nested Plot → saved Fragment → image
  Sources; Escape returns each retained node; stage navigation and folder filing;
  narrow viewport and reduced motion.
