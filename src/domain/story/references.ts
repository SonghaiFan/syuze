import { captureAssets } from "@/domain/capture/assets";
import type { AssetKind } from "@/domain/capture/assets";
import type { CaptureAsset } from "@/domain/capture/types";
import type { StoryNode, StoryRevision, StorySource } from "./types";

export interface Attachment {
  id: string; kind: AssetKind | "document"; title: string; text: string; url: string | null;
  captureId?: string; itemKey?: string; storyId?: string; sourceRevisionId?: string; documentKind?: string;
}

/** The same attachment identity/content feeds the canvas pile and the document fan. */
export function resolveAttachments(sources: StorySource[], state: { captures: CaptureAsset[]; nodes: StoryNode[]; revisions: StoryRevision[] }): Attachment[] {
  return sources.flatMap((source): Attachment[] => {
    const capture = state.captures.find(c => c.id === source.id);
    if (capture || source.kind === "asset") {
      const items = capture ? captureAssets({ ...capture, note_asset:undefined, note: source.note ?? capture.note }) : [];
      const keys = source.itemKeys ?? (source.media ? [...(source.note?.trim() ? ["note"] : []), ...source.media.map(m => m.asset_id)] : undefined);
      const selected = items.filter(a => !keys || keys.includes(a.itemKey));
      if (selected.length) return selected.map(a => ({ ...a, title: a.kind === "image" ? "Photo" : a.kind === "audio" ? "Voice note" : "Note" }));
    } else {
      const node = state.nodes.find(n => n.id === source.id);
      const revision = state.revisions.find(r => r.id === source.revisionId && r.node_id === source.id);
      if (node && revision) return [{ id: node.id, kind: "document", title: source.title || node.title, text: revision.body, url: null, storyId: node.id, sourceRevisionId: revision.id, documentKind: node.kind }];
    }
    return [{ id: source.id, kind: "text", title: source.title || "Source", text: "Original unavailable. Retry after synchronization.", url: null }];
  });
}
