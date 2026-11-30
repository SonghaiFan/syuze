# Demo narrative workflow

AI is deliberately disconnected while the complete workflow is evaluated.
Interview questions use the persisted fallback; the transcription worker leaves
queued jobs pending and does not claim/send audio to OpenRouter. Original uploads
and verification continue normally. Existing transcripts are preserved. Audio
previews explicitly explain that the demo has not transcribed them.

## Using the same whiteboard

1. Capture notes, photos and voice on the phone. Wait for originals to sync.
2. Group Assets into Spatial stacks and file them in an Assets folder. Entering Development creates Fragment documents using prepared demo text or a local fallback.
3. Drag Fragments into the Development table. A Cell's summary action creates its Plot; choosing it again opens that Plot.
4. Organize Plots in the Editing columns, then choose **Memoir** in the header bar. Chapters follow the columns: every Reader-step column that holds Plots becomes one Chapter (Plots read level by level, then top to bottom). The memoir binds them into a book that prints each Chapter with the photos and voice notes behind it. Choosing **Memoir** again reuses the book while the columns are unchanged; moving a Plot writes a new adopted revision and keeps the old text in History. **Edit as document** opens the same memoir as a paper with Sources and History.
5. Open a document's full view. **Edit** edits the existing paper directly. **Save revision** creates a candidate; **Use this version** explicitly adopts it. Closing an unfinished edit retains a draft; **Resume draft** restores it.

**Sources** and **History** are small, document-local disclosures. Sources show read-only notes, photos, audio and saved upstream document snapshots. History previews a revision in the same paper and offers explicit adoption. Saving or adopting never rewrites downstream source snapshots or original media. A missing saved revision is reported as unavailable, never replaced with today's text.

The former Story workshop panel is removed. Auxiliary controls appear only after the document opening spring settles; closing removes them before the return flight. Resize transitions suspend them too. The same text editor and document DOM node return to the canvas. No AI is called.

## Persistence and permissions

Migration `202610150025_story_workflow.sql` adds:

- `story_nodes`: Fragment, Plot, Chapter or Memoir identity, title, stage Folder,
  Plot origin Folder, position, optimistic version and adopted revision pointer.
- `story_revisions`: immutable body, `demo`/`human` provenance, ordered source
  snapshots and author. Fragment sources reference composite `capture_assets`;
  later stages pin another node's revision ID. Original media remain in Storage.
- `write_story`: authenticated owner/editor commands for create, revise, adopt and
  move. Membership, source project/stage, verified attachment count, Folder stage,
  revision ownership and expected version are checked server-side. Command
  receipts make retries idempotent. RLS exposes rows only to project members.

The board projects story cards; they are never written into the raw Spatial
note document. Stories poll for remote changes. Per-user/project/tab local drafts
survive refresh; a failed command can be retried with its original ID. A conflict
retains editor text: dismiss the failed command, inspect the shared version, then
explicitly keep your text against that version or reload the adopted document.
Drafts are browser-local, not a substitute for database backups. Markdown export
is not a complete project/media backup.

## Validation

- `npm run test:story`: rollback-only full narrative chain, immutable references,
  explicit adoption, idempotency, stale versions, Folder constraints and RLS.
- `npm run test:board-style`: native projection/source separation and story movement.
- `node scripts/check-transcription.mjs`: provider contract tests use injected mocks;
  default demo worker is separately checked to make no claims or provider calls.
- `npm run lint`, `npm run build`, `npm run test:spatial`.

Local Chromium acceptance covers creation through Markdown export, editor refresh
recovery, candidate/adoption behavior, memoir-to-original navigation, two-tab conflicts,
stale-source warnings, actual Plot dragging and phase/position restoration. Real
phone microphone/background behavior remains a separate device check.

## Spatial workflow and the blue boat demo

The public `/desktop?demo=start` and `/desktop?demo=example` routes run entirely in browser memory. They do not authenticate, access Supabase, or store progress. Reload resets the fixture. Demo media comes from the allowlisted `/api/demo/media/[key]` endpoint. Normal authenticated projects retain database persistence.

- Start: 20 original captures (5 images, 3 audio recordings, 12 notes).
- Example: the originals grouped into 8 stacks and 8 Fragment documents, loose beside a Characters × Hero’s Steps table.

Assets folders support double-click full canvas with native stacking and arrangement. Entering Development creates one Fragment per unassigned source stack filed in an Assets folder using prepared demo prose or a local fallback. Each Fragment displays its document in front of original assets; its full view includes read-only references. Drag Fragments into table cells to organize them. Guest stage changes animate the same Spatial nodes from their current positions into predefined groups/cells, awaiting filing completion before switching. Each stage demonstrates one group with a pointer on its first entry, then stays open. The first forward departure organizes the remaining groups without a pointer, starting groups 180ms apart with a shared camera and waiting for all filing to finish. Already organized groups are skipped; manually displaced groups are restored. Backward navigation and repeat visits preserve layouts and skip animation. Assets start loose, with empty folders; a demonstration pointer shows marquee selection, stack formation, and filing. Editing to Memoir assembles Chapter snapshots into the final reader. Reduced motion follows the same sequence without long travel.

Development cells produce Plot revisions with immutable Fragment source references. Editing offers nine Reader steps and three demo levels (main narrative, recollection, supplementary). Read order is column-first, then level, then card y/x within a cell. The guest Demo uses the same header bar, column rule and book as an authenticated project; only the data backend differs. The prepared story has five Plots in five Editing columns, so its memoir has five Chapters. Generation uses prepared prose or local templates; repeated generation creates candidate revisions. The optional preset arrangement demonstrates five Plots and three Chapters, then a downloadable memoir. `npm run test:guest-demo` checks grouping, Plot identity/references and refresh reset without network calls.

The authenticated seed command `npm run demo:blueboat` remains separate and preserves existing work. No demo generation calls AI.
