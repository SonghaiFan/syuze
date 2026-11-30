<h1 align="center">
  <a href="https://syuze.songhai.site">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/brand/lockup-dark.svg" />
      <img src=".github/brand/lockup-light.svg" width="360" alt="syuze 叙仄" />
    </picture>
  </a>
</h1>

<p align="center"><b>Keep the voices, photographs and little moments that make a life.</b></p>

<p align="center">
  <a href="https://github.com/SonghaiFan/syuze">GitHub</a> ·
  <a href="https://syuze.songhai.site">Live app</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="docs/asset-items.md">Assets architecture</a> ·
  <a href="fixtures/demo/chen-yuanzhou/README.md">Demo story</a> ·
  <a href="README.zh-CN.md">中文</a>
</p>

![The syuze board: photos, written notes and a voice note from the demo story, with the story folders beside them.](.github/brand/screenshot.jpg)

syuze 叙仄 is a collaborative storytelling whiteboard and family-memory capture app. The desktop workspace organizes stories; the mobile view captures photos, voice recordings, and notes. Fabula is the codebase's working name: it still appears in scripts, the demo account and the database.

## Run locally

For phone recording without installing certificates, run `npm run dev:mobile` (requires `cloudflared` in addition to the prerequisites below). This starts local Supabase, the demo account, Fabula, and a temporary Cloudflare HTTPS tunnel. Open the printed **Desktop** link, sign in, and scan its QR code with your phone, or open the printed **Phone** link directly and sign in with the same account. Allow microphone access in the phone browser.

Keep the terminal open. Ctrl-C stops both Fabula and the tunnel; Supabase and its data remain. The public demo URL changes on each run and requires internet access. Use synthetic/demo material for this development link. If port 3000 is busy, use `PORT=3001 npm run dev:mobile`.

Requirements: Node.js 22 or newer/npm, Docker Desktop, and the Supabase CLI. From the repository root, run:

```bash
npm ci
npm run dev:local
```

The script starts local Supabase, applies pending migrations, prepares the demo account and its personal project, writes the local Supabase browser settings to the ignored `.env.local`, and starts Fabula with Socket.IO over HTTP. Open `http://localhost:3000/desktop` or `http://localhost:3000/mobile`. Set `PORT` to use a different app port.

Browser microphone access works on HTTP localhost, but a phone visiting a LAN HTTP address needs a secure HTTPS context for recording. Use `HTTPS=1 npm run dev:local` for the existing local certificates, and trust their issuing certificate on each test device. Merely bypassing a certificate warning may not enable recording. A trusted HTTPS development domain is another option. `HTTPS=0` explicitly disables certificate auto-detection in the custom server.

Local demo account:

- Email: `demo@fabula.test`
- Password: `FabulaDemo2026!`

The demo account exists only in the local Supabase database. `npm run dev:local` restores its password on each run. The script refuses non-local Supabase URLs and never saves the service-role key. Stop the app with Ctrl-C; stop Supabase separately with `supabase stop`.

The fictional Chen Yuanzhou demo pack contains **5 images, 5 written notes, and 3 Chinese voice notes**, filed under Hero, Allies, Space, Magic Object, and Subplot 1. Images were created with Codex's built-in image generation; audio uses macOS speech synthesis. No OpenRouter calls or transcription are involved. With local Supabase running, set `FABULA_DEMO_EMAIL` and `FABULA_DEMO_PASSWORD` to the local demo account above, then run `node scripts/seed-demo-assets.mjs`. It seeds the existing **Fabula Demo Project**, verifies downloaded originals by SHA-256, and can be rerun without duplicating items. See [demo assets and story](fixtures/demo/chen-yuanzhou/README.md).

Useful commands: `npm run dev` runs the web app against the current `.env.local` (use `dev:local` or `dev:mobile` for the background worker); `npm run dev:next` runs Next.js without the custom Socket.IO server; `npm run lint` runs TypeScript checks; `npm run build` creates a production build.

See [current Assets architecture](docs/asset-items.md) and `supabase/migrations/` for the implemented data contracts. Earlier architecture and implementation-plan documents are historical design records.

## Assets and Spatial items

Assets are individual source items: each photo is a Spatial image, each recording is a voice item, and each written capture is a text item. A phone submission is only a durable upload envelope; it is not a combined memory card. Images use Spatial's existing continuous open/close presentation. Voice items provide play/pause, seek, elapsed/total time and playback speed. Assets never automatically transcribe audio. Stacking into Fragments and transcription belong to later-stage work.

The board stores native Spatial items (`schemaVersion: 2`). The old `placedCards / stickyNotes / imageStickers` format, legacy import/export converters and old canvas components have been removed. There is no migration adapter. **Export board layout** downloads editable board items only, not an archive of original media.

Captured originals remain immutable in private Storage. Each captured item has its own versioned layout and folder assignment. Upload retries retain the entire submission in IndexedDB until all media are verified and linked. Concurrent layout changes are rejected rather than silently overwriting another device. Editable board drafts remain local until acknowledged; conflicts offer downloading local edits or loading the shared board.

Project invitations and authenticated socket notifications remain available through **Library → Project & sharing**. The retained transcription backend supports explicit future requests and immutable revisions, including protection against late AI replacing human edits; there is no transcription UI in Assets.

- `npm run test:p0`: native board serialization and rejection of the old format.
- `npm run test:p1`: immutable uploads, project isolation and upload recovery.
- `npm run test:p2` / `npm run test:asset-items`: independent item layout, permissions, command replay, conflicts and no automatic transcription.
- `npm run test:p3`: explicit transcription jobs, provider error handling and revision protection.
- `npm run test:ab`, `npm run test:folders`: capture and folder contracts.
- `npm run test:spatial`, `npm run test:board-style`: geometry/motion and Fabula adapter checks.
- `node scripts/check-socket.cjs`: socket project authorization.

## Canvas maintenance

The canvas runtime in `src/spatial` is a maintained MIT-licensed fork. Edit its JavaScript modules directly; it is no longer generated with string-replacement patches. `mount.js` connects interactions to `bridge.ts`; `dom.js` owns shared DOM/icon helpers, `alignment.js` owns snapping geometry, and `camera-layout.js` owns framing calculations. `board-panels.js` owns search/layer/phase panel presentation and `context-menu.js` owns menu presentation; both delegate board actions back to the runtime.

To review an upstream update, build its editor and run `python3 scripts/port-spatial.py path/to/whie-board`. This stages an ignored `.spatial-upstream/` snapshot with commit and source hashes. It never rewrites runtime files or tests, and refuses to overwrite an existing snapshot (`--output` selects a new directory). Compare the snapshot with the maintained modules and port selected changes manually, retaining the license and validating behavior. `src/spatial/upstream.json` records the original import, not the current fork's contents.

The base CSS and editor bundle remain vendored; use scoped overrides in `fabula.css`. `spatial.css` is generated only by `node scripts/scope-spatial-css.mjs` when intentionally updating the base styles.

The greenfield local reset was explicitly scoped to Docker Supabase and Fabula browser storage. `FABULA_LOCAL_RESET_EPOCH` enables a one-time, app-namespaced browser reset before authentication and upload hooks start, only when the configured Supabase upstream is loopback. Existing Fabula tabs must reload; other websites and remote databases are unaffected. `node scripts/dev-local.mjs --seed-only` restores the empty local demo account/project without starting another server.

See [current Assets architecture and validation](docs/asset-items.md). Older planning and validation documents describe superseded prototypes.

### Demo narrative workflow

The full **Assets → Fragments → Plots → Chapters → Memoir** workflow is available
from **Document full view · Demo** on the desktop whiteboard. AI calls are paused;
questions and documents use editable fallback output, and audio originals stay
available without pretending they have been transcribed. See
[the workflow guide](docs/story-workflow.md) for filing, revision adoption,
source navigation, export, and `npm run test:story`.

### 访客 Demo（不接 AI、不保存）

运行 `npm run dev`，打开 `/desktop?demo=start`（开始整理）或 `/desktop?demo=example`（体验 Development）。无需登录或运行 Supabase；访客操作仅保留在当前页面内存中，刷新恢复初始示例。正常登录项目仍使用数据库保存。

《那只掉漆的小蓝船》包含 20 份虚构素材。Assets 只显示 notes、语音和图片；双击 Folder 进入画布，用 Spatial stack 分组。切换 Development 后，stack 生成带原始素材引用的 Fragment 文档。示例入口预置 8 个 Fragment，可拖入人物 × Hero’s Steps 表格。切换 Editing 时，会先按预设把 Fragment 移入 Development Cell，再汇总为 5 个 Plot，动画结束后才切换阶段。Editing 使用 9 个 Reader’s Steps × 3 个 Levels；拖入 Plot 决定阅读顺序，进入回忆录时按示例章节组织为三章。Assets 初始散落在画布上，Folder 为空。每个阶段首次进入时，用鼠标演示一组操作后停留；首次离开时，剩余卡片以 180ms 错峰自动整理，不显示鼠标。后退与重复进入立即切换，保留当前布局。回忆录成品可阅读三章、下载 Markdown。原始素材内容不变，全程不调用 AI。

`npm run demo:blueboat` 仍可为本地登录账号导入持久化示例；它与访客入口相互独立。

## Visual identity

The syuze mark is four lines of a quatrain, 起承转合, with the third line (转, the turn) rising by one line weight. It refines the earlier seven-line pingze mark: `public/brand/syuze-symbol.svg` is the master, `syuze-symbol-small.svg` is the 16-px-grid cut used for the UI mark and SVG favicon, and `syuze-favicon-tile.svg` drives `favicon.ico`; `npm run brand:assets` exports everything else. `src/components/ui/Brand.tsx` shares the mark and serif wordmark across the landing page, sign-in, capture and desktop workspace. The landing page uses warm paper, ink and the phrase “Life, told anew.” A single text column, concise copy and a text-only demo link leave generous whitespace; the mark appears once in the header. The original paper-and-shadow background and Frank signature remain on the landing page. English and Chinese share the same layout.

Run `npm run brand:assets` to reproduce the cropped display mark, adaptive light/dark SVG favicon, multi-size ICO, Apple touch icon and 192/512px app icons. The source SVG is the only geometry input. The web manifest exposes app icons and branding; it does not add offline support.

<br />

<!-- series-footer:start -->

<p align="center">
<a href="https://github.com/SonghaiFan/narrative-graph"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/ttng.svg" width="32" height="32" alt="ttng" title="ttng" /></a>&nbsp;
  <a href="https://github.com/SonghaiFan/cytocausal"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/cytocausal.svg" width="32" height="32" alt="cytocausal" title="cytocausal" /></a>&nbsp;
  <a href="https://github.com/SonghaiFan/aethel"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/aethel.svg" width="32" height="32" alt="Aethel" title="Aethel" /></a>&nbsp;
  <a href="https://github.com/SonghaiFan/visdelta"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/visdelta.svg" width="32" height="32" alt="VisDelta" title="VisDelta" /></a>&nbsp;
  <a href="https://github.com/SonghaiFan/syuze"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/syuze.svg" width="32" height="32" alt="syuze" title="syuze" /></a>&nbsp;
  <a href="https://github.com/SonghaiFan/news-metro"><img src="https://raw.githubusercontent.com/SonghaiFan/SonghaiFan/main/assets/series/news-metro.svg" width="32" height="32" alt="News Metro" title="News Metro" /></a>
</p>

<p align="center"><a href="https://github.com/SonghaiFan/access">Access</a> · <a href="https://github.com/SonghaiFan/perspectiva">Perspectiva</a></p>

<p align="center"><sub>Frank series · Made by <a href="https://github.com/SonghaiFan">Songhai Fan</a></sub></p>

<!-- series-footer:end -->

<p align="right">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/brand/frank-signature-dark.svg" />
    <img src=".github/brand/frank-signature-light.svg" width="72" alt="Frank" />
  </picture>
</p>

## License

Original project code is available under the [MIT license](LICENSE). Third-party code, fonts and media retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).
