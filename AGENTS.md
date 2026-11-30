# Repository Guidelines

## Project Structure & Module Organization

A collaborative storytelling whiteboard (product name **syuze 叙仄**; "Fabula" is the internal codename and the card system) using Next.js, React, the Spatial canvas, Zustand, and Socket.IO.

- `src/app/`: page routes (`/desktop`, `/mobile`), layout, global styles, and API handlers for interviews and uploads.
- `src/components/`: whiteboard, cards, stickers, and audio controls; `src/hooks/`: session, viewport, and mobile voice workflows.
- `src/domain/`: board and capture contracts; `src/spatial/`: the maintained canvas fork and Fabula adapter; `src/lib/`: state, sockets, and durable media uploads. Server helpers belong in `src/lib/server/`.
- `public/`: project branding and static images. `FABULA.md` contains original workspace notes; commercial deck artwork and guide text are excluded from this distribution.
- `server.js`: custom HTTP/HTTPS server and Socket.IO session broadcasts. `certs/` contains local certificate configuration.

## Build, Test, and Development Commands

- `npm ci`: install dependencies from the committed lockfile.
- `npm run dev:local`: start Docker-backed Supabase, apply pending migrations, seed the local demo account/project, and run Fabula with Socket.IO.
- `npm run demo:reset`: reset the local demo account (`demo@fabula.test`) to its start: the Blue Boat originals loose on the Assets board, nothing organized or drafted. Earlier demo projects are archived. Drafting Fragments, Plots, Chapters and the Memoir goes through `src/domain/story/draft.ts` (AI is a TODO there; fallback is prepared demo text or an editable compilation).
- `npm run dev:mobile`: run the local stack with a temporary Cloudflare HTTPS tunnel and phone-ready QR code; requires `cloudflared`.
- `npm run dev`: run the custom server on port 3000 (override with `PORT`), accessible over the LAN.
- `npm run dev:https`: request HTTPS using local certificates; inspect startup output because missing certificates cause HTTP fallback.
- `npm run dev:next`: run Next.js alone; use the custom server for Socket.IO workflows.
- `npm run lint`: run TypeScript checks (`tsc --noEmit`), despite the script name.
- `npm run build`: create the production build; `npm start`: serve it through the custom server.

## Coding Style & Naming Conventions

Follow existing TypeScript/TSX style: two-space indentation, double quotes, semicolons, and strict types. Use PascalCase component filenames, `useCamelCase` hooks, and camelCase utilities. Prefer `@/` imports for source modules. Keep browser interactions in client components and secrets in server code. ESLint configuration exists; the lint script checks types. No formatter is configured.

## Visual System & UX Principles

Brand: **syuze 叙仄**. The four-line 起承转合 mark is the source of truth (`public/brand/syuze-symbol.svg`, with the 16-px cuts `syuze-symbol-small.svg` and `syuze-favicon-tile.svg`); preserve its geometry and regenerate exports with `npm run brand:assets`. Use `components/ui/Brand.tsx` for the serif wordmark and mark, with warm paper/ink tokens. `scripts/build-brand-assets.mjs` exports favicons and app icons. Landing uses the editorial serif identity; workspace controls retain their compact sans typography. Use this name for every user-visible product name; "Fabula" stays in code, assets and `FABULA.md`.

Read this before adding or restyling any UI. Source of truth for values: the `--fb-*` tokens in `src/app/globals.css`. Reuse tokens and shared components; do not invent new colors, radii, shadows, durations, or panel shapes.

### Character

A quiet, paper-like workspace for gathering voices, photos and notes into a story. Calm, hairline-flat, low-chroma; the *content* (cards, photos, folders) carries the color, the *chrome* stays out of the way. Soft glass panels float over a pale cool canvas; no heavy shadows, no saturated fills, no gradients. Motion is physical (springs, retained elements that travel between states) rather than decorative.

### One palette, three surfaces

Landing (`/`), sign-in, mobile capture (`/mobile`) and the board (`/desktop`) share one warm off-white, low-chroma palette; they differ in density, not in language.

- **Palette:** canvas `--fb-canvas` `#f4f1ea` (warm paper), cards `--fb-surface` `#fcfbf8`, ink `--fb-ink` `#1f1e1b`, muted `--fb-ink-muted`, glass chrome `--fb-glass-bg`, list panels `--fb-panel-bg` (near-opaque so text stays legible over cards). Neutrals are warm-tinted; the only cool colors are the Klein-blue accent and the focus ring. Shell names (`--background`, `--foreground`, `--muted`, `--surface`, `--accent`, `--line`) are aliases of these values; use either, never a new hex. Accent is Klein blue `#002fa7` (user-adjustable on the board). Semantic: `--signal #b4573a` (recording, drop targets, snap guides, attention), `--success #5c7a5f`, `--danger #a4412f`.
- **Shared controls:** pill buttons (`.btn`, ink-filled `.btn-primary`, glass `.btn-outline`), tinted-fill inputs (`.input`, `--fb-field`, blue focus border), the same `--fb-focus` ring everywhere. The serif display face (`.font-serif-display`) is the one voice for headlines on landing, sign-in and the mobile question.
- **Density:** landing and mobile are spacious and touch-sized (44px targets, 15–20px text); the board is dense (36px controls, 13px text). Do not mix the two scales on one screen.
- **Gotcha:** vendored `style.css` also sets `--surface`, `--accent` and `--ink` on `:root` (`fabula.css` re-points `.spatial` at our tokens). If you change one of them, change it in `globals.css` and check the board; do not fork a second value.

### Tokens (`:root` in `globals.css`)

| Group | Tokens | Rule |
| --- | --- | --- |
| Color (board) | `--fb-canvas`, `--fb-ink`, `--fb-ink-muted`, `--fb-ink-faint`, `--fb-glass-bg`, `--fb-glass-border`, `--fb-hover`, `--fb-active`, `--fb-field`, `--fb-focus`, `--fb-toolbar-bg`, `--fb-toolbar-ink` | Hover is a 8% neutral wash (`--fb-hover`); selected/active row is `--fb-active`; text fields use `--fb-field`. |
| Radius | `--fb-radius-control` 8 · `-card` 12 · `-panel` 17 · `-dialog` 20 · `-pill` 999 | Round buttons and tabs are pills; panels 17; dialogs 20; list rows and inputs 8–9. |
| Elevation | `--fb-shadow-panel`, `-popup`, `-card`, `-toolbar` | Panels and popups float; cards stay hairline-flat and lift only on hover or when spread. Dark toolbars use `-toolbar`. |
| Type | `--fb-text-caption` 11 · `-body` 13 · `-title` 14 · `-reading` 17 | 13px is the control and list size. Panel titles are 14/500, never larger. Reading text (documents, memoir) is 17/1.75, 16 below 600px. Captions (counts, times, hints) 10–11. |
| Fonts | `--font-sans` (Inter → system, PingFang SC), `--font-serif` (`.font-serif-display`) | Serif only for display headlines (landing, sign-in, mobile guided question). Board canvas text uses Unica via the vendored CSS. Numbers that change use `tabular-nums`. |
| Layout | `--fb-inset` 24 (14 on phones) · `--fb-panel-top` 76 · `--fb-panel-bottom` 90 · `--fb-panel-width` · `--fb-row-height` 40 · `--fb-control-size` 36 | Panels live between the top bar and the bottom controls and never cover the zoom or add buttons. |
| Motion | `--fb-dur-fast` 150 (hover) · `--fb-dur` 220 (state) · `--fb-dur-slow` 500 (folder/stack flight) · `--ease` (UI) · `--fb-ease-flight` (canvas) | Entrances use `.animate-pop` (panels, toasts), `.animate-rise` (page content), `.animate-fade`. Always honour `prefers-reduced-motion` (a global override exists; any new animation must not fight it). |
| Stacking | `--fb-z-chrome` 10 · `-popup` 20 · `-rail` 35 · `-panel` 50 · `-sheet` 65 · `-stage` 70 · `-toast` 100 | Pick the nearest tier; do not add arbitrary z-index values. |

Legacy rules in `fabula.css` and `globals.css` (`.cv-*`) still contain raw hex values; leave them until the surrounding code is touched, then migrate to tokens. **New code must use tokens.**

### Component reuse (extend, do not fork)

- **Side panels:** use `src/components/ui/Panel.tsx` (`Panel`, `CloseButton`) with the `.fb-panel-*`, `.fb-row`, `.fb-row-action`, `.fb-icon-btn` classes. `FolderDrawer` and `ProjectAssetsPanel` are the reference uses. A new panel is a new body inside `Panel`, not new chrome. The Spatial Phases panel (`#panel` in `src/spatial`) is the visual reference these match: glass, 17px radius, 14px title, round close control, 40px rows.
- **Buttons/inputs (shell):** `.btn`, `.btn-primary`, `.btn-outline`, `.btn-lg`, `.input` in `globals.css`. Text-only secondary actions are muted text that darkens on hover (`text-[var(--muted)] hover:text-[var(--foreground)]`), not outlined buttons.
- **Surfaces:** every React overlay on the board (panels, stage bar, rails, notices, launchers) is `.floating`, the same glass as Spatial's `.glass`, plus a token radius; use `.fb-notice` for transient status/error lines and `.panel-surface` for opaque cards in the shell. Never hand-roll cream or white surfaces (`#faf9f4`, `bg-white/95`) or `box-shadow` values.
- **Spatial chrome is the reference.** React UI is restyled to match the vendored toolbar, pills, popups and Phases panel, never the other way round. When vendored CSS misbehaves inside our UI (e.g. `button svg{margin:auto}` pushing menu icons around), fix it with a scoped override in `fabula.css`, not by editing generated files.
- **Full views of assets:** a voice note or note opens as the asset sheet (`src/spatial/asset-sheet.js`: a modal over the dimmed board, grown out of its card; documents stay the immersive full view); a photo opens in the document view with its caption under it. A voice note's transcript is separate from the original and never replaces it. The guest demo reveals scripted transcripts and captions (no AI); real projects leave `transcribe`/`saveCaption` as TODO(ai) stubs in `useCaptureBoard`.
- **Canvas objects:** cards, stickers, folders, voice items and documents are Spatial items (`src/spatial`). Add behavior there through `bridge.ts`/`fabula.css`, not with parallel React overlays.
- **Canvas source:** `src/spatial/*.js` is maintained directly, including `mount.js` and the canvas markup. Do not add source-rewriting patches. `scripts/port-spatial.py` stages upstream snapshots for manual review and never overwrites the runtime. Base CSS (`style.css`, `text-editor.css`, `mdx-lite.css`) and `vendor/` stay vendored; `spatial.css` is generated by `scripts/scope-spatial-css.mjs`. Fabula-owned styling goes in `fabula.css`, `globals.css` or React components.
- Check for an existing class or component before writing a new one. If two screens need the same thing, promote it to `components/ui/` and a `.fb-*` class and migrate both.

### Interaction rules (keep these consistent)

- **Dismissal:** every panel, dialog and overlay closes with its round ✕ (top right of its header) and with `Esc`. A panel's first focusable control is its close button (`autoFocus` when opened by keyboard).
- **Selection:** a selected canvas object gets a 2px accent outline; folders outline the lid. Multi-select by marquee drag on the background or Shift+click. Resize grips are small dots at corners/edges, visible only on hover. Selection toolbar is a dark pill (`--fb-toolbar-bg`) docked bottom-center.
- **Hover:** canvas cards scale 1.012 and deepen their shadow; chrome buttons get the `--fb-hover` wash. Never both a color change and a size change on chrome.
- **Focus mode:** when a folder or stack is opened, the rest of the board sits under one blurred veil (`.stack-scrim`: canvas colour, 10px blur) instead of being dimmed; a folder lays the veil under its contents, a stack over the folder too, and an open stack also nudges its neighbours away on a spring. Chrome stays at full strength.
- **Filing by drag:** dragging a card over a folder shows a drop target (signal-colored ring or the folder opening); dropping files it. Snap guides are 1px `--signal` lines. Every drag shows its hint in the dark pill `#drop-hint`.
- **Spatial continuity:** one retained element travels between pile, spread, folder and document states (springs in `spring.js`/`motion.js`). Do not unmount and remount an object to change its presentation; animate the same node. See the `responsive-object-continuity` skill.
- **Feedback:** transient confirmation is the dark pill toast (`.animate-pop`, top center); persistent problems are inline `role="alert"` text with a retry action in the same spot. Save state is a quiet 11px "Saved" status, never a modal.
- **Less is more:** one control per job. Phase switching lives only in the Phases panel (and the demo stage bar); other panels never repeat it, nor add intro paragraphs or tabs that restate the title. Before adding UI, check whether an existing control already does the job.
- **Phases:** Assets → Development → Editing. The header bar has a fourth button, **Memoir**, that is not a board phase: it writes one Chapter per Editing column that holds Plots (Reader order) and the memoir that binds them, then opens the bound book (`src/components/memoir/MemoirBook.tsx`: hardcover, two-page spread, pages that turn). **Edit as document** in the book opens the same memoir as a paper. The guest demo runs this exact path through `SpatialBoardView`; it only swaps the data backend (`GuestWorkspace`) and choreographs the earlier stages. Switching a phase keeps overlays mounted and resets folder view; the stage switcher is a pill at top center, the current step uses `aria-current="step"` and an inverted (dark) fill.
- **Empty and loading states:** one muted sentence with the next action ("Capture a memory on your phone, or double-click to write a note"). No spinners on the canvas.
- **Mobile capture:** one question at a time in serif display type, a single 80px record button (ink fill; `--signal` with breathing ring while recording), photo as a secondary 48px outlined round button, 44px minimum touch targets, safe-area padding. Secondary flows (write a note, project sharing) sit behind a `<details>` disclosure.
- **Language:** the whole app is bilingual (English / 中文); see Internationalization. A language switch is always reachable: top of the landing page, below the sign-in form, in the mobile header, and in the board's top-right actions.

### Visual transitions (canvas motion)

How things move between states is part of the product: it is how a visitor understands what became what. Code: `src/spatial/phase-transition.js`, `stack-radial.js`, `motion.js`, `spring.js`; the stack veil and push live in `mount.js` (`updateStackModal`).

- **Phases are places.** Assets, Development, Editing and the Memoir sit side by side on one long canvas; only the workspace being worked in is drawn. Switching is a real camera move (pan and zoom together on one spring), not a cross-fade: the workspace being left is kept in the world beside the next one, then released. Each phase reserves its own horizontal area (`RESERVED` in `phase-transition.js`) so the old and the new workspace never overlap, even when documents that will land in the new one do not exist yet. The Memoir arrives from the right and its chapters fly in from the left into the book's shell; closing reverses it (`driftBoard`).
- **The wait is the animation.** AI output is a random timer plus a default (`draftDocument`, a TODO(ai)). On the first forward visit to a phase, the originals fly in from the left into the pending area and wait there with a loader; each document appears when it is written, bursting from the stack's centre. Every later visit is only the camera move. Do not replay the flight on later visits.
- **One veil for every focus level.** An open folder or stack puts a blurred canvas-coloured veil (`.stack-scrim`) over the rest of the board, never `opacity` dimming. A stack also nudges its neighbours away on a spring (small: about 56 units at most, nearest first) and they glide back on a softer curve. Back out one level at a time: stack, then folder; Esc and the back button follow the same order. A stack or folder closes by itself when its last card leaves.
- **Stacks with a document are centred.** Sources share the document's centre, not its top edge, and open in a ring around the document (`radialStackLayout`); a plain stack of originals opens as a grid.
- **Springs, not eased tweens.** Sample `springFrames` and replay it with the Web Animations API (`easing: "linear"`). Camera about 90/18, flights about 170/21, an elastic arrival about 230/14 (stiffness/damping). Reduced motion removes every one of these.

**Gotchas that cost time**

- **A card's position lives in its own `transform`** (`translate(x,y) rotate(r)`). The individual `scale` and `rotate` properties are applied outside that, so animating `scale` multiplies the position and drags the card toward the canvas origin: it looks like it grows from a corner. To scale a card about its centre, animate `transform` itself (`translate(x,y) rotate(r) scale(s)`, `transform-origin` centre). The individual `translate` property is fine for additive offsets (stack push).
- **Release fills.** A finished animation with `fill: "both"` keeps overriding the node's own `transform`, `translate` and `opacity`; cancel it when it ends (and on a timer, because a hidden page may never finish it).
- **`render()` rewrites each node's classes**, so a transition class must be re-added in the same task before its value changes, or the change snaps instead of gliding.
- **Never wait on an animation to finish** to remove a ghost or clone; also set a timer.
- **Check geometry, not just that it runs.** A browser pane that is not on screen does not advance animations, so screenshots lie. Pause the animation at `currentTime = 0` and compare `getBoundingClientRect()` centres at the start and at the end (they must match for a centred pop); read keyframes and `getAnimations()` for the rest. Confirm visually in a visible window before calling a motion done.

### Internationalization (English / 中文)

- **English is the key.** Write user-visible text as `t("English sentence")` (client, via `useT()` from `@/lib/i18n/LocaleProvider`) or `translate(locale, key)` (server components, with `getLocale()` from `@/lib/i18n/server`). Add the Chinese in `src/lib/i18n/catalog.ts`. Unknown text is returned unchanged, so user content and error messages are safe to pass through `t()` at the point of display. Interpolate with `{name}` placeholders: `t("{n} of {total}", { n, total })`. Keys containing `{n}`/`{total}` (digits only) or other placeholders double as patterns, so a rendered "3 items" can still be translated; do not give a placeholder key a loose shape that would match user text.
- **Choose-once locale:** the choice is the `syuze-locale` cookie (read on the server, so there is no flash), falling back to `Accept-Language`. `LanguageToggle` switches it and refreshes server components. Never hard-code a language in a new screen; never store a translated string in the database (store the English key or the user's own words).
- **Canvas chrome:** the vendored Spatial canvas builds its DOM from fixed strings, so it is translated in place by `src/lib/i18n/domTranslator.ts` (exact text, `{pattern}`, numbered `3. Trials` and ` · `-joined labels; attributes `title`/`aria-label`/`placeholder`). It skips user content (`.item-body`, `.item-title`, rich text, editable areas). Add the new string to the catalog rather than editing generated files. Chinese-source strings in vendored code (e.g. the Development table) are listed with their English key and flip automatically; when a mixed string must round-trip, add both forms to `catalog.ts` (see `enOverrides`).
- **Terms:** Assets 素材 · Development 发展 · Editing 编辑 · Memoir 回忆录 · Fragment 片段 · Plot 情节 · Chapter 章节. Keep Chinese copy short and in the product's quiet tone.
- **Demo story content** (the fictional 《那只掉漆的小蓝船》 in `src/domain/demo`) stays Chinese in both languages; only the surrounding UI is translated.
- Run `npm run test:i18n` after touching the catalog (checks placeholders, duplicate keys and round-trips).

### Accessibility baseline

Icon-only controls need `aria-label` and `title`; toggles use `aria-pressed`; status text uses `role="status"`, errors `role="alert"`; focus ring is `:focus-visible` (1.5px ink on the shell, `--fb-focus` on the board). Do not remove focus outlines. Minimum interactive size: 36px on the dense board chrome, 44px on mobile capture.

### Checklist before shipping UI

1. Colors, radii, shadows, durations, z-indexes come from `--fb-*` / existing semantic tokens.
2. A panel, tab, row or close control is the shared one, visually identical to the Phases panel.
3. Esc and ✕ dismiss it; keyboard focus order is sensible; reduced motion still works.
4. Checked on the board (`/desktop?demo=example`) and, if relevant, `/mobile`; `npm run lint` passes.

## Testing Guidelines

No dedicated test framework or coverage threshold is configured. `npm run test:p0` checks backups; `npm run test:p1`, `npm run test:p2` and `npm run test:p3` run rollback-only local database checks for materials, boards and transcription; P3 also checks provider error handling. `node scripts/check-socket.cjs` checks project socket authorization. `npm run test:i18n` checks the English/中文 catalog. Run type checks and a production build before submitting. Manually verify desktop/mobile pairing, session isolation, sticker synchronization, uploads, and voice playback when affected. Record the browsers/devices and results; microphone flows need a secure browser context.

## Commit & Pull Request Guidelines

History mixes `feat: ...`, descriptive refactor messages, and generic `update` commits. Prefer concise, specific, imperative subjects such as `feat: add voice playback controls`. PRs should explain changes, link issues, list validation, and include UI screenshots.

## Security & Agent Instructions

Keep OpenRouter credentials (`OPENROUTER_API_KEY`) in `.env.local`; never commit credentials, recordings, or certificate private keys.

For library/API/CLI documentation questions, resolve with `npx ctx7@latest library <name> "<full question>"`, then fetch with `npx ctx7@latest docs <libraryId> "<full question>"`. Limit to three commands; report quota failures and suggest login or `CONTEXT7_API_KEY`. Ordinary refactoring and business-logic review do not require documentation lookup.
