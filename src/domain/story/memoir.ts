import type { CaptureAsset } from "@/domain/capture/types";
import type { StoryNode, StoryRevision, StorySource } from "./types";

export interface MemoirMedia { id: string; kind: "image" | "audio"; url: string; caption: string }
export interface MemoirChapter { node?: StoryNode; revision?: StoryRevision; media: MemoirMedia[] }
export interface MemoirBookData { node: StoryNode; revision?: StoryRevision; chapters: MemoirChapter[] }
interface MemoirState { nodes: StoryNode[]; revisions: StoryRevision[]; captures: CaptureAsset[] }

/**
 * The memoir as the book prints it: the chapters its adopted revision was built from, each as the
 * exact snapshot that was saved (never today's text), with the photos and voice notes behind them.
 */
export function readMemoir(state: MemoirState, memoirId: string): MemoirBookData | null {
  const node = state.nodes.find(n => n.id === memoirId && n.kind === "memoir");
  if (!node) return null;
  const snapshot = (ref: StorySource) => state.revisions.find(r => r.id === ref.revisionId && r.node_id === ref.id);
  const revision = state.revisions.find(r => r.id === node.adopted_revision_id);
  const chapters = (revision?.sources || []).map(ref => {
    const chapter = snapshot(ref);
    return { node: state.nodes.find(n => n.id === ref.id), revision: chapter, media: chapter ? chapterMedia(state, chapter.sources) : [] };
  });
  return { node, revision, chapters };
}

/** Chapter → Plots → Fragments → captures: every ready photo and recording in reading order. */
function chapterMedia(state: MemoirState, plots: StorySource[]): MemoirMedia[] {
  const snapshot = (ref: StorySource) => state.revisions.find(r => r.id === ref.revisionId && r.node_id === ref.id);
  const seen = new Set<string>(), media: MemoirMedia[] = [];
  for (const plot of plots) for (const fragment of snapshot(plot)?.sources || []) for (const ref of snapshot(fragment)?.sources || []) {
    const capture = state.captures.find(c => c.id === ref.id);
    for (const m of capture?.media || []) {
      if (!m.url || m.state !== "ready" || seen.has(m.id) || (ref.itemKeys && !ref.itemKeys.includes(m.asset_id))) continue;
      seen.add(m.id);
      media.push({ id: m.id, kind: m.kind, url: m.url, caption: m.caption || "" });
    }
  }
  return media;
}
