# Third-party notices

The root MIT license applies to original project code, not third-party components or user uploads.

- The maintained Spatial canvas retains its original MIT notice at `src/spatial/LICENSE` and records the imported revision in `src/spatial/upstream.json`.
- The vendored editor at `src/spatial/vendor/mdx-lite.js` retains its bundled React, Scheduler, React DOM and classnames copyright headers. Full installed dependency license texts, including these MIT notices, are collected in `THIRD_PARTY_LICENSES.txt`.
- The fictional demo images were generated for this project. Its voice samples use macOS synthetic speech, not recordings of participants; see `fixtures/demo/chen-yuanzhou/README.md`. The macOS speech engine and voice are not distributed here. No blanket software license is asserted over third-party speech technology.
- The commercial Fabula booklet, transcription and card artwork are not included. Names left in code and historical database migrations are compatibility identifiers.
- Dependencies retain their package licenses. In particular, sharp/libvips components include LGPL-3.0-or-later components; if redistributing native binaries, preserve their notices and satisfy their corresponding-source/relinking requirements. Package references and license texts are listed in `THIRD_PARTY_LICENSES.txt`.

User recordings, family photos, transcripts, database backups and credentials belong outside Git. The software license grants no rights over a user's materials.

Run `npm ci` and `npm run notices` after dependency updates. The generated inventory is platform-specific; other-platform binary distributions retain their own package notices.
