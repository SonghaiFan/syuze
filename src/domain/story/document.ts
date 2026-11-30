import { resolveAttachments } from "./references";
import type { CaptureAsset } from "@/domain/capture/types";
import type { StoryNode, StoryRevision, StorySource } from "./types";

interface DocumentState {
  nodes: StoryNode[]; revisions: StoryRevision[]; captures: CaptureAsset[];
  canEdit: boolean; ephemeral: boolean; draftKey: string; pending: boolean; error: string;
  write: (payload?: Record<string, unknown>) => Promise<StoryNode>;
  dismiss: () => void;
}

// Read on demand: polling may refresh history, but never replace an editor's draft.
export function createDocumentAccess(state: () => DocumentState) {
  return {
    read(id: string, revisionId?: string, savedTitle?: string) {
      const s = state(), node = s.nodes.find(n => n.id === id);
      const history = s.revisions.filter(r => r.node_id === id && (!revisionId || r.id === revisionId));
      return node && (!revisionId || history.length) ? { node: revisionId ? { ...node, title: savedTitle ?? node.title, adopted_revision_id: revisionId } : node, history, canEdit: !revisionId && s.canEdit,
        ephemeral: s.ephemeral, draftKey: `${s.draftKey}:${id}`, pending: !revisionId && s.pending, error: revisionId ? "" : s.error } : null;
    },
    references(sources: StorySource[]) {
      return resolveAttachments(sources, state());
    },
    write: (payload?: Record<string, unknown>) => state().write(payload),
    dismiss: () => state().dismiss(),
  };
}
