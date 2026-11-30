# Fabula / white-board motion alignment — 2026-10-15

Reference: the local `whie-board` working tree, based on `d10e4908e72ad2ecfe4539f56c5c492e0193ba6f`. It contains uncommitted upstream changes. `src/spatial/upstream.json` records that fact and the exact app source SHA-256; the reference checkout was not edited.

## Changes

- Folder-close camera uses the upstream default spring again: stiffness 400, damping 38, mass 1. Removed Fabula's 400 / 20 / .25 override.
- Folder filing gathers the original item 96 world units above the folder, then sinks behind it using the upstream two-stage springs and phase boundary.
- Opening a folder from Fabula's reveal entry point goes directly through upstream folder layout/camera fitting. Removed forced zoom to .8 and the separate 380ms timer before opening. Locate-only movement retains the current zoom and uses the shared camera spring.
- Restored upstream hand-mode click behavior and image render signatures, preserving the image node when only its note changes.
- Incoming sync waits for gestures, filing, viewers, local saves, camera/item/lid animation and finite CSS transitions to finish. Pending events coalesce; the bridge reads the latest state afterward. Identical echoes refresh bridge bookkeeping without repainting or moving the camera.
- Material edit/delete/duplicate protections, durable upload/persistence, and voice playback remain in the Fabula adapter. Empty folders stay closed and closing releases background dimming immediately, as previously requested.
- Adapter patches and lifecycle source generate the shipped implementation; regenerating twice gives the same output.

`motion.js`, `spring.js`, `model.js`, `presentation-motion.js`, `image-viewer.js`, and the unscoped canvas stylesheet remain identical to the reference. The scoped stylesheet and Fabula product styling are intentional differences.

## Browser evidence

Chromium, isolated synthetic fixtures at 1280 × 900 and 390 × 844; no user data or browser storage reset.

All 53 browser assertions passed. The comparison scenario checks:

- Full WAAPI keyframes, durations and destinations for folder open/close, camera fitting/return, zoom, fit, stack open/close, filing gather, and interrupted reversal. Random sampling is fixed equally in both fixtures.
- Filing sink destination and settling duration within two display frames; wheel and space-drag camera destinations; image presentation geometry and retained image DOM.
- Sync injected during folder opening/closing, zoom and filing: no synchronous read/repaint, no premature animation cancellation, and eventual delivery of the latest queued update. Gather-to-sink animation replacement is intentional in both implementations.
- Protected original deletion is refused; image presentation has no editable caption toolbar.
- Identical sync echoes produce no DOM mutations or camera movement; narrow-screen camera paths and reduced-motion behavior remain aligned.

The sync bridge in this fixture simulates incoming notifications and merged saves. This verifies the actual canvas adapter's scheduling; it is not a new end-to-end Supabase/Socket.IO/network test. No native Spatial pixel-equivalence, physical-phone, Safari, or deployment claim is made.

## Reproduce

Start `node scripts/serve-spatial-motion-check.mjs`. It serves only local comparison fixtures on `127.0.0.1:4190`; set `SPATIAL_REFERENCE` if the reference checkout is elsewhere.

Using Playwright CLI, open `http://127.0.0.1:4190/fabula.html`, then run:

```sh
playwright-cli run-code --filename scripts/spatial-tests/browser-motion-parity.scenario.js
```

The scenario creates and closes its own browser context. Screenshot output is under `output/playwright/`. It does not touch the user's application session.

Additional checks: 29 Spatial unit tests, TypeScript checks, production build with `FABULA_DIST_DIR=.next/production-check`, and `git diff --check` passed.
