import type { StoryNode, StoryRevision } from "./types";
import { draftDocument } from "./draft";
import { editingColumns } from "./columns";

/** A fresh view of the story each time it is read; writes elsewhere may land between steps. */
export interface StoryAccess {
  read: () => { nodes: StoryNode[]; revisions: StoryRevision[]; folders: { id: string; stage: string; step_key: string; position: number }[] };
  write: (payload?: Record<string, unknown>) => Promise<StoryNode>;
  /** Pull the latest rows after a write (a no-op for in-memory stories). */
  refresh?: () => Promise<void>;
}
type Section = { id: string; title: string; plotIds: string[] };

/** Same id for the same chapter slot, so reopening the memoir finds the chapters it already wrote. */
async function stableId(projectId: string, key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`chapter:${projectId}:${key}`));
  const h = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function until<T>(story: StoryAccess, ready: (view: ReturnType<StoryAccess["read"]>) => T | false) {
  const deadline = performance.now() + 6000;
  for (;;) {
    await story.refresh?.();
    const found = ready(story.read());
    if (found) return found;
    if (performance.now() > deadline) throw Error("Document is syncing. Please try again.");
    await new Promise(resolve => setTimeout(resolve, 60));
  }
}

const sameSources = (revision: StoryRevision | undefined, wanted: { id: string; revisionId: string | null }[]) =>
  !!revision && revision.sources.length === wanted.length && revision.sources.every((s, i) => s.id === wanted[i].id && s.revisionId === wanted[i].revisionId);

/**
 * Write one Chapter per Editing column and the Memoir that binds them, then say whether the memoir is
 * new or rewritten (the book then opens by binding) or was already current. Drafting goes through `draftDocument` (AI is a TODO there). An existing document whose sources
 * changed receives a new revision that is adopted, so the earlier text stays in its history.
 * With `stream`, a first memoir resolves after Chapter 1 and `done` settles when the rest have been written.
 */
export async function ensureMemoir(story: StoryAccess, projectId: string, labels: { chapter: (n: number, title: string) => string; memoir: string }, stream = false): Promise<{ id: string; bind: boolean; done: Promise<void> }> {
  const first = story.read();
  const columns = editingColumns(first.nodes, first.folders);
  if (!columns.length) throw Error("Arrange Plots into the Editing columns first.");

  // `start` reads what is needed and sets the draft going; the returned function writes it. Chapters are drafted
  // together (as parallel model calls would be) and written one after another.
  const start = (id: string, kind: "chapter" | "memoir", title: string, sources: StoryNode[], fallback: string, options: { quick?: boolean; extraWait?: number } = {}) => {
    const { nodes, revisions } = story.read();
    // One memoir per project, whichever id it was first written under.
    const existing = kind === "memoir" ? nodes.find(n => n.kind === "memoir") : nodes.find(n => n.id === id);
    id = existing?.id ?? id;
    const wanted = sources.map(n => ({ id: n.id, revisionId: n.adopted_revision_id }));
    if (existing && sameSources(revisions.find(r => r.id === existing.adopted_revision_id), wanted)) return async () => ({ node: existing, changed: false });
    const drafting = draftDocument({ ...options, projectId, kind, title, sourceIds: sources.map(n => n.id), nodes, inputs: sources.map(n => ({ title: n.title, body: revisions.find(r => r.id === n.adopted_revision_id)?.body || "" })) });
    return async () => {
    const draft = await drafting;
    const heading = draft.title || title || fallback;
    const written = await story.write({ op: existing ? "revise" : "create", id, kind, title: heading, version: existing?.version, source: draft.source, sources: wanted, body: draft.body });
    if (existing) {
      // A rewritten document becomes current; its previous revision stays in history.
      const before = revisions.filter(r => r.node_id === id).length;
      const latest = await until(story, view => { const rows = view.revisions.filter(r => r.node_id === id); return rows.length > before ? rows[rows.length - 1] : false; });
      const fresh = story.read().nodes.find(n => n.id === id) ?? written;
      await story.write({ op: "adopt", id, version: fresh.version, revisionId: latest.id });
    }
    return { node: await until(story, view => view.nodes.find(n => n.id === id && n.adopted_revision_id) ?? false), changed: true };
    };
  };

  const memoirId = await stableId(projectId, "memoir");
  const chapterStart = async (column: (typeof columns)[number], i: number, options: { quick?: boolean; extraWait?: number } = {}) =>
    start(await stableId(projectId, column.key), "chapter", "", column.plots, labels.chapter(i + 1, column.plots[0].title), options);

  // First time only: the book can open as soon as Chapter 1 is written. The rest are written (a stream, for now) while it
  // is being read, and each one that lands is added to the memoir's sources, so the book grows page by page.
  if (stream && columns.length > 1 && !first.nodes.some(n => n.kind === "memoir")) {
    const commits = await Promise.all(columns.map((column, i) => chapterStart(column, i, { extraWait: i * 1300 })));
    const chapters: StoryNode[] = [(await commits[0]()).node];
    const opened = await start(memoirId, "memoir", "", chapters, labels.memoir, { quick: true })();
    const done = (async () => {
      for (let i = 1; i < commits.length; i++) {
        chapters.push((await commits[i]()).node);
        await start(memoirId, "memoir", "", [...chapters], labels.memoir, { quick: i < commits.length - 1 })();
      }
    })();
    return { id: opened.node.id, bind: opened.changed, done };
  }

  const commits = await Promise.all(columns.map((column, i) => chapterStart(column, i)));
  const chapters: StoryNode[] = [];
  for (const commit of commits) chapters.push((await commit()).node);
  const memoir = await start(memoirId, "memoir", "", chapters, labels.memoir)();
  return { id: memoir.node.id, bind: memoir.changed, done: Promise.resolve() };
}
