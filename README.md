<h1 align="center">
  <a href="https://syuze.songhai.site">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/brand/lockup-dark.svg" />
      <img src=".github/brand/lockup-light.svg" width="360" alt="syuze 叙仄" />
    </picture>
  </a>
</h1>

<p align="center"><b>Keep the voices, photographs and little moments that make a life.</b></p>

<p align="center">留住声音、照片，以及生活里值得记下的小事。</p>

<p align="center">
  <a href="https://github.com/SonghaiFan/syuze">GitHub</a> ·
  <a href="https://syuze.songhai.site">Live app / 在线体验</a> ·
  <a href="#run-locally--本地运行">Run locally / 本地运行</a> ·
  <a href="docs/asset-items.md">Assets architecture / 素材架构</a> ·
  <a href="fixtures/demo/chen-yuanzhou/README.md">Demo story / 示例故事</a>
</p>

![The syuze board: photos, written notes and a voice note from the demo story, with the story folders beside them.](.github/brand/screenshot.jpg)

syuze 叙仄 is a collaborative storytelling whiteboard and family-memory capture app. The desktop workspace organizes stories; the mobile view captures photos, voice recordings, and notes. Fabula is the codebase's working name: it still appears in scripts, the demo account and the database.

syuze 叙仄 是一个协作讲故事的白板，也是收集家庭记忆的工具。桌面端用来整理故事，手机端用来拍照、录音和记笔记。Fabula 是代码里沿用的工作名，脚本、示例账号和数据库里仍然能看到它。

## Run locally / 本地运行

For phone recording without installing certificates, run `npm run dev:mobile` (requires `cloudflared` in addition to the prerequisites below). This starts local Supabase, the demo account, Fabula, and a temporary Cloudflare HTTPS tunnel. Open the printed **Desktop** link, sign in, and scan its QR code with your phone, or open the printed **Phone** link directly and sign in with the same account. Allow microphone access in the phone browser.

想用手机录音又不想安装证书，可以运行 `npm run dev:mobile`（除了下面的环境要求，还需要 `cloudflared`）。它会启动本地 Supabase、示例账号、Fabula，以及一条临时的 Cloudflare HTTPS 隧道。打开终端里打印的 **Desktop** 链接并登录，用手机扫描页面上的二维码；也可以直接打开打印的 **Phone** 链接，用同一个账号登录。在手机浏览器里允许使用麦克风。

Keep the terminal open. Ctrl-C stops both Fabula and the tunnel; Supabase and its data remain. The public demo URL changes on each run and requires internet access. Use synthetic/demo material for this development link. If port 3000 is busy, use `PORT=3001 npm run dev:mobile`.

终端保持打开。Ctrl-C 会同时停止 Fabula 和隧道；Supabase 及其数据会保留。公开的示例地址每次运行都会变，并且需要联网。这条开发链接只用于虚构或示例素材。如果 3000 端口被占用，使用 `PORT=3001 npm run dev:mobile`。

Requirements: Node.js 22 or newer/npm, Docker Desktop, and the Supabase CLI. From the repository root, run:

环境要求：Node.js 22 或更新版本和 npm、Docker Desktop、Supabase CLI。在仓库根目录运行：

```bash
npm ci
npm run dev:local
```

The script starts local Supabase, applies pending migrations, prepares the demo account and its personal project, writes the local Supabase browser settings to the ignored `.env.local`, and starts Fabula with Socket.IO over HTTP. Open `http://localhost:3000/desktop` or `http://localhost:3000/mobile`. Set `PORT` to use a different app port.

脚本会启动本地 Supabase，应用尚未执行的迁移，准备示例账号及其个人项目，把本地 Supabase 的浏览器配置写入已被忽略的 `.env.local`，并通过 HTTP 启动带 Socket.IO 的 Fabula。打开 `http://localhost:3000/desktop` 或 `http://localhost:3000/mobile`。设置 `PORT` 可以换用其他端口。

Browser microphone access works on HTTP localhost, but a phone visiting a LAN HTTP address needs a secure HTTPS context for recording. Use `HTTPS=1 npm run dev:local` for the existing local certificates, and trust their issuing certificate on each test device. Merely bypassing a certificate warning may not enable recording. A trusted HTTPS development domain is another option. `HTTPS=0` explicitly disables certificate auto-detection in the custom server.

浏览器在 HTTP 的 localhost 上可以使用麦克风，但手机通过局域网 HTTP 地址访问时，录音需要 HTTPS 安全上下文。使用 `HTTPS=1 npm run dev:local` 可以启用现有的本地证书，并在每台测试设备上信任签发这些证书的根证书。只是跳过证书警告可能无法开启录音。也可以使用受信任的 HTTPS 开发域名。`HTTPS=0` 会明确关闭自定义服务器的证书自动检测。

Local demo account:

本地示例账号：

- Email: `demo@fabula.test`<br>邮箱：`demo@fabula.test`
- Password: `FabulaDemo2026!`<br>密码：`FabulaDemo2026!`

The demo account exists only in the local Supabase database. `npm run dev:local` restores its password on each run. The script refuses non-local Supabase URLs and never saves the service-role key. Stop the app with Ctrl-C; stop Supabase separately with `supabase stop`.

示例账号只存在于本地 Supabase 数据库中。每次运行 `npm run dev:local` 都会恢复它的密码。脚本会拒绝非本地的 Supabase 地址，也不会保存 service-role 密钥。用 Ctrl-C 停止应用；Supabase 需要单独用 `supabase stop` 停止。

The fictional Chen Yuanzhou demo pack contains **5 images, 5 written notes, and 3 Chinese voice notes**, filed under Hero, Allies, Space, Magic Object, and Subplot 1. Images were created with Codex's built-in image generation; audio uses macOS speech synthesis. No OpenRouter calls or transcription are involved. With local Supabase running, set `FABULA_DEMO_EMAIL` and `FABULA_DEMO_PASSWORD` to the local demo account above, then run `node scripts/seed-demo-assets.mjs`. It seeds the existing **Fabula Demo Project**, verifies downloaded originals by SHA-256, and can be rerun without duplicating items. See [demo assets and story](fixtures/demo/chen-yuanzhou/README.md).

虚构的陈远舟示例素材包含 **5 张图片、5 条文字笔记和 3 条中文语音**，分别归在 Hero、Allies、Space、Magic Object 和 Subplot 1 下。图片用 Codex 内置的图像生成制作，音频用 macOS 语音合成生成，不调用 OpenRouter，也不做转写。本地 Supabase 运行时，把 `FABULA_DEMO_EMAIL` 和 `FABULA_DEMO_PASSWORD` 设为上面的本地示例账号，然后运行 `node scripts/seed-demo-assets.mjs`。它会把素材写入现有的 **Fabula Demo Project**，用 SHA-256 校验下载的原件，重复运行也不会产生重复条目。详见[示例素材与故事](fixtures/demo/chen-yuanzhou/README.md)。

Useful commands: `npm run dev` runs the web app against the current `.env.local` (use `dev:local` or `dev:mobile` for the background worker); `npm run dev:next` runs Next.js without the custom Socket.IO server; `npm run lint` runs TypeScript checks; `npm run build` creates a production build.

常用命令：`npm run dev` 使用当前的 `.env.local` 运行网页应用（需要后台任务时用 `dev:local` 或 `dev:mobile`）；`npm run dev:next` 只运行 Next.js，不带自定义的 Socket.IO 服务器；`npm run lint` 运行 TypeScript 检查；`npm run build` 生成生产构建。

See [current Assets architecture](docs/asset-items.md) and `supabase/migrations/` for the implemented data contracts. Earlier architecture and implementation-plan documents are historical design records.

已实现的数据约定见[当前的素材架构](docs/asset-items.md)和 `supabase/migrations/`。更早的架构和实施计划文档是历史设计记录。

## Assets and Spatial items / 素材与 Spatial 条目

Assets are individual source items: each photo is a Spatial image, each recording is a voice item, and each written capture is a text item. A phone submission is only a durable upload envelope; it is not a combined memory card. Images use Spatial's existing continuous open/close presentation. Voice items provide play/pause, seek, elapsed/total time and playback speed. Assets never automatically transcribe audio. Stacking into Fragments and transcription belong to later-stage work.

素材是一条条独立的原始条目：每张照片是一个 Spatial 图片，每段录音是一个语音条目，每段文字是一个文本条目。手机上的一次提交只是一个可靠的上传封包，不会合成一张记忆卡片。图片沿用 Spatial 现有的连续展开与收起效果。语音条目支持播放/暂停、拖动进度、已播放/总时长和播放速度。素材永远不会自动转写音频。叠成片段（Fragment）和转写属于后续阶段的工作。

The board stores native Spatial items (`schemaVersion: 2`). The old `placedCards / stickyNotes / imageStickers` format, legacy import/export converters and old canvas components have been removed. There is no migration adapter. **Export board layout** downloads editable board items only, not an archive of original media.

白板存储原生的 Spatial 条目（`schemaVersion: 2`）。旧的 `placedCards / stickyNotes / imageStickers` 格式、旧的导入导出转换器和旧的画布组件都已移除，没有迁移适配器。**Export board layout** 只下载可编辑的白板条目，不打包原始媒体文件。

Captured originals remain immutable in private Storage. Each captured item has its own versioned layout and folder assignment. Upload retries retain the entire submission in IndexedDB until all media are verified and linked. Concurrent layout changes are rejected rather than silently overwriting another device. Editable board drafts remain local until acknowledged; conflicts offer downloading local edits or loading the shared board.

采集的原件在私有 Storage 中保持不可变。每个采集条目都有自己带版本的布局和文件夹归属。上传重试时，整个提交会保存在 IndexedDB 中，直到所有媒体都校验并关联完成。并发的布局修改会被拒绝，而不会悄悄覆盖另一台设备的改动。可编辑的白板草稿在被确认前保存在本地；发生冲突时，可以下载本地修改，或载入共享白板。

Project invitations and authenticated socket notifications remain available through **Library → Project & sharing**. The retained transcription backend supports explicit future requests and immutable revisions, including protection against late AI replacing human edits; there is no transcription UI in Assets.

项目邀请和经过认证的 socket 通知仍然可以通过 **Library → Project & sharing** 使用。保留的转写后端支持将来明确发起的请求和不可变的修订版本，并防止晚到的 AI 结果覆盖人工编辑；素材阶段没有转写界面。

- `npm run test:p0`: native board serialization and rejection of the old format.<br>`npm run test:p0`：原生白板的序列化，以及拒绝旧格式。
- `npm run test:p1`: immutable uploads, project isolation and upload recovery.<br>`npm run test:p1`：不可变上传、项目隔离和上传恢复。
- `npm run test:p2` / `npm run test:asset-items`: independent item layout, permissions, command replay, conflicts and no automatic transcription.<br>`npm run test:p2` / `npm run test:asset-items`：独立的条目布局、权限、命令重放、冲突，以及不自动转写。
- `npm run test:p3`: explicit transcription jobs, provider error handling and revision protection.<br>`npm run test:p3`：明确发起的转写任务、服务商错误处理和修订保护。
- `npm run test:ab`, `npm run test:folders`: capture and folder contracts.<br>`npm run test:ab`、`npm run test:folders`：采集与文件夹的约定。
- `npm run test:spatial`, `npm run test:board-style`: geometry/motion and Fabula adapter checks.<br>`npm run test:spatial`、`npm run test:board-style`：几何与动效，以及 Fabula 适配层检查。
- `node scripts/check-socket.cjs`: socket project authorization.<br>`node scripts/check-socket.cjs`：socket 的项目权限。

## Canvas maintenance / 画布维护

The canvas runtime in `src/spatial` is a maintained MIT-licensed fork. Edit its JavaScript modules directly; it is no longer generated with string-replacement patches. `mount.js` connects interactions to `bridge.ts`; `dom.js` owns shared DOM/icon helpers, `alignment.js` owns snapping geometry, and `camera-layout.js` owns framing calculations. `board-panels.js` owns search/layer/phase panel presentation and `context-menu.js` owns menu presentation; both delegate board actions back to the runtime.

`src/spatial` 中的画布运行时是一个持续维护的 MIT 许可分支。直接编辑其中的 JavaScript 模块；它不再通过字符串替换补丁生成。`mount.js` 把交互连接到 `bridge.ts`；`dom.js` 负责共用的 DOM 和图标工具，`alignment.js` 负责吸附几何，`camera-layout.js` 负责取景计算。`board-panels.js` 负责搜索、图层和阶段面板的呈现，`context-menu.js` 负责菜单的呈现；两者都把白板操作交回运行时处理。

To review an upstream update, build its editor and run `python3 scripts/port-spatial.py path/to/whie-board`. This stages an ignored `.spatial-upstream/` snapshot with commit and source hashes. It never rewrites runtime files or tests, and refuses to overwrite an existing snapshot (`--output` selects a new directory). Compare the snapshot with the maintained modules and port selected changes manually, retaining the license and validating behavior. `src/spatial/upstream.json` records the original import, not the current fork's contents.

审阅上游更新时，先构建它的编辑器，再运行 `python3 scripts/port-spatial.py path/to/whie-board`。它会在已被忽略的 `.spatial-upstream/` 中暂存一份带提交和源文件哈希的快照。它从不改写运行时文件或测试，也拒绝覆盖已有的快照（用 `--output` 指定新目录）。把快照和维护中的模块对比，手动移植选中的改动，保留许可声明并验证行为。`src/spatial/upstream.json` 记录的是最初导入的版本，不是当前分支的内容。

The base CSS and editor bundle remain vendored; use scoped overrides in `fabula.css`. `spatial.css` is generated only by `node scripts/scope-spatial-css.mjs` when intentionally updating the base styles.

基础 CSS 和编辑器打包文件仍然是外部引入的；在 `fabula.css` 中用限定作用域的覆盖样式修改。只有在有意更新基础样式时，才用 `node scripts/scope-spatial-css.mjs` 生成 `spatial.css`。

The greenfield local reset was explicitly scoped to Docker Supabase and Fabula browser storage. `FABULA_LOCAL_RESET_EPOCH` enables a one-time, app-namespaced browser reset before authentication and upload hooks start, only when the configured Supabase upstream is loopback. Existing Fabula tabs must reload; other websites and remote databases are unaffected. `node scripts/dev-local.mjs --seed-only` restores the empty local demo account/project without starting another server.

全新的本地重置明确限定于 Docker 中的 Supabase 和 Fabula 的浏览器存储。只有当配置的 Supabase 上游是本机回环地址时，`FABULA_LOCAL_RESET_EPOCH` 才会在认证和上传钩子启动前，对本应用命名空间下的浏览器数据做一次性重置。已打开的 Fabula 标签页需要刷新；其他网站和远程数据库不受影响。`node scripts/dev-local.mjs --seed-only` 会恢复空的本地示例账号和项目，而不再启动一个服务器。

See [current Assets architecture and validation](docs/asset-items.md). Older planning and validation documents describe superseded prototypes.

详见[当前的素材架构与验证](docs/asset-items.md)。较早的规划和验证文档描述的是已被取代的原型。

### Demo narrative workflow / 示例叙事流程

The full **Assets → Fragments → Plots → Chapters → Memoir** workflow is available from **Document full view · Demo** on the desktop whiteboard. AI calls are paused; questions and documents use editable fallback output, and audio originals stay available without pretending they have been transcribed. See [the workflow guide](docs/story-workflow.md) for filing, revision adoption, source navigation, export, and `npm run test:story`.

完整的 **素材 → 片段 → 情节 → 章节 → 回忆录** 流程，可以从桌面白板上的 **Document full view · Demo** 进入。AI 调用暂停；问题和文档使用可编辑的后备输出，音频原件始终可用，不会假装已经转写。归档、采纳修订、跳转来源、导出以及 `npm run test:story`，详见[流程说明](docs/story-workflow.md)。

### Guest demo (no AI, no persistence) / 访客 Demo（不接 AI、不保存）

Run `npm run dev`, then open `/desktop?demo=start` (start organizing) or `/desktop?demo=example` (try Development). No sign-in or Supabase instance is required; guest edits live only in page memory and reset on refresh, while signed-in projects continue saving to the database.

运行 `npm run dev`，打开 `/desktop?demo=start`（开始整理）或 `/desktop?demo=example`（体验 Development）。无需登录或运行 Supabase；访客操作仅保留在当前页面内存中，刷新恢复初始示例。正常登录项目仍使用数据库保存。

*The Chipped Little Blue Boat* contains 20 fictional source items. Assets displays notes, voice notes, and images; double-click a Folder to enter its canvas and group items with Spatial stacks. Switching to Development turns stacks into Fragment documents linked to their original assets. The example entry pre-populates 8 Fragments that can be dragged into the Characters × Hero's Steps grid. Switching to Editing first moves Fragments into preset Development Cells, then summarizes them into 5 Plots before transitioning once the animation finishes. Editing uses 9 Reader's Steps × 3 Levels; dragging Plots determines reading order, and entering Memoir organizes them into three sample chapters. Assets start scattered on the canvas with empty Folders. On the first entry to each stage, a guided cursor demonstrates one action and pauses; on first departure, remaining cards auto-organize with a 180 ms stagger and no cursor. Stepping back or re-entering switches immediately and preserves the current layout. The finished Memoir can be read across three chapters and downloaded as Markdown. Original assets stay untouched and no AI is called.

《那只掉漆的小蓝船》包含 20 份虚构素材。Assets 只显示 notes、语音和图片；双击 Folder 进入画布，用 Spatial stack 分组。切换 Development 后，stack 生成带原始素材引用的 Fragment 文档。示例入口预置 8 个 Fragment，可拖入人物 × Hero’s Steps 表格。切换 Editing 时，会先按预设把 Fragment 移入 Development Cell，再汇总为 5 个 Plot，动画结束后才切换阶段。Editing 使用 9 个 Reader’s Steps × 3 个 Levels；拖入 Plot 决定阅读顺序，进入回忆录时按示例章节组织为三章。Assets 初始散落在画布上，Folder 为空。每个阶段首次进入时，用鼠标演示一组操作后停留；首次离开时，剩余卡片以 180ms 错峰自动整理，不显示鼠标。后退与重复进入立即切换，保留当前布局。回忆录成品可阅读三章、下载 Markdown。原始素材内容不变，全程不调用 AI。

`npm run demo:blueboat` can still import the persistent sample for a local signed-in account; it is independent of the guest demo entry.

`npm run demo:blueboat` 仍可为本地登录账号导入持久化示例；它与访客入口相互独立。

## Visual identity / 视觉识别

The syuze mark is four lines of a quatrain, 起承转合, with the third line (转, the turn) rising by one line weight. It refines the earlier seven-line pingze mark: `public/brand/syuze-symbol.svg` is the master, `syuze-symbol-small.svg` is the 16-px-grid cut used for the UI mark and SVG favicon, and `syuze-favicon-tile.svg` drives `favicon.ico`; `npm run brand:assets` exports everything else. `src/components/ui/Brand.tsx` shares the mark and serif wordmark across the landing page, sign-in, capture and desktop workspace. The landing page uses warm paper, ink and the phrase “Life, told anew.” A single text column, concise copy and a text-only demo link leave generous whitespace; the mark appears once in the header. The original paper-and-shadow background and Frank signature remain on the landing page. English and Chinese share the same layout.

syuze 的标志是一首绝句的四行：起承转合，其中第三行（转）上移一个笔画宽度。它是在早先七行平仄标志基础上的提炼：`public/brand/syuze-symbol.svg` 是母版，`syuze-symbol-small.svg` 是按 16 像素网格裁切的版本，用于界面标志和 SVG favicon，`syuze-favicon-tile.svg` 用来生成 `favicon.ico`；其余文件都由 `npm run brand:assets` 导出。`src/components/ui/Brand.tsx` 让首页、登录页、采集页和桌面工作区共用同一个标志和衬线字标。首页使用暖纸色、墨色和“Life, told anew.”这句话。单栏文字、简短的文案和纯文字的示例链接留出了大量留白；标志只在页眉出现一次。原有的纸与光影背景和 Frank 签名仍保留在首页。英文和中文使用相同的版式。

Run `npm run brand:assets` to reproduce the cropped display mark, adaptive light/dark SVG favicon, multi-size ICO, Apple touch icon and 192/512px app icons. The source SVG is the only geometry input. The web manifest exposes app icons and branding; it does not add offline support.

运行 `npm run brand:assets` 可以重新生成裁切后的展示用标志、自适应浅色/深色的 SVG favicon、多尺寸 ICO、Apple touch 图标，以及 192/512 像素的应用图标。源 SVG 是唯一的几何输入。Web manifest 提供应用图标和品牌信息，不提供离线支持。

## License / 许可证

Original project code is available under the [MIT license](LICENSE). Third-party code, fonts and media retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).

本项目原创代码采用 [MIT 许可证](LICENSE)。第三方代码、字体和媒体保留各自的许可证，见[第三方声明](THIRD_PARTY_NOTICES.md)。

---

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
