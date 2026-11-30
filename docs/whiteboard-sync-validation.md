> Historical validation of the earlier adapter. Current greenfield behavior is documented in [asset-items.md](asset-items.md).

# Whiteboard UX sync validation — 2026-10-15

Upstream: `whie-board` at `d10e4908e72ad2ecfe4539f56c5c492e0193ba6f`. Source and editor-bundle hashes are recorded in `src/spatial/upstream.json`; the vendored MIT license is retained.

## Integration

- Folder fan layout, folder previews and filing motion, edge/corner resizing, inline sticky editing, and continuous document/image rich-text presentation now use the upstream implementation.
- Fabula retains its project bridge, stage folders, capture details, phone pairing, feed/library, protected originals, transcript workflow, and persisted layout commands.
- Adapter corrections keep empty sticky titles editable, save/close on an outside click, retain voice controls in expanded legacy documents, preserve legacy image captions in snapshots, and clean up viewer/editor resources on unmount.
- Historical import validation: re-vendoring twice produced identical generated files. The patch generator has since been retired; the canvas is now maintained directly. Upstream updates are staged separately by `scripts/port-spatial.py` for manual review. `npm run test:spatial` runs the retained geometry/motion checks.

## Local production evidence

Built successfully with `FABULA_DIST_DIR=.next/production-check npm run build`, then served through the production custom HTTP/Socket.IO server on port 3105. The separate output directory leaves the existing development server's build files alone.

Chrome desktop at 1440 × 960 and the mobile route at 390 × 844 were exercised with synthetic content in temporary, isolated local Supabase projects. Browser assertions covered:

- Authentication, all 11 Assets folders, phase switching, folder movement/reload, folder hide/show, QR pairing, feed and library entry points.
- Inline title/body edits and reload, rich-text selection formatting, repeated document open/close, and outside-click save/close.
- Edge resize and persisted geometry, text duplication, stack/unstack, native folder acquisition preview, filing, folder fan-out, and moving a note back to its parent space.
- Phone photo plus written context saved as one capture, actual private storage upload/linking, automatic desktop arrival, and the Fabula asset detail dialog.
- Protected captures cannot be deleted or duplicated through canvas controls.
- Recording through Chrome's synthetic microphone, original audio upload/linking, canvas playback, and audio/transcript details.
- Legacy photo captions survive repeated image presentation and reload; legacy voice documents retain their player and human transcript.

The workflow run passed 32 assertions; the motion run passed 15 assertions, including five repeated setup assertions. Both reported zero browser runtime exceptions; the motion run also recorded zero console errors.

Local screenshots and reports are in ignored `output/playwright/` (`production-validation.json`, `motion-validation.json`, and `production-*.png`). Test users, project rows and synthetic private-storage objects were removed after validation.

## Automated checks

Passed: TypeScript (`npm run lint`), 29 engine tests (`npm run test:spatial`), backup round-trip (`test:p0`), asset ownership/immutable uploads (`test:p1`), additive capture/folder schema (`test:ab`), the Fabula bridge/media regression (`test:board-style`), folder permission/layout checks (`test:folders`), persistent snapshots/revisions/project isolation (`test:p2`), transcription retry/lease fencing/human revision protection (`test:p3`), and socket authorization (`node scripts/check-socket.cjs`).

This is local production-build evidence. Physical iPhone Safari/Chrome, microphone hardware, background recording, public HTTPS tunnel access and deployment were not exercised in this run. No external AI request was needed for the browser tests.
