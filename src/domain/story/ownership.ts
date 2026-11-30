import { assetId, captureAssets } from "@/domain/capture/assets";
import type { CaptureAsset, InterviewFolder } from "@/domain/capture/types";
import type { Phase } from "@/domain/board/types";
import type { StoryNode, StoryRevision, StorySource } from "./types";

export interface StoryWorkspace {
  captures: CaptureAsset[]; folders: InterviewFolder[]; nodes: StoryNode[]; revisions: StoryRevision[];
}

/** History retains its originals. Revisions do not silently transfer ownership. */
export function fragmentAssetOwners(state: Pick<StoryWorkspace, "captures" | "nodes" | "revisions">) {
  const owners = new Map<string, Set<string>>();
  const fragments = new Set(state.nodes.filter(n => n.kind === "fragment").map(n => n.id));
  for (const revision of state.revisions) {
    if (!fragments.has(revision.node_id)) continue;
    for (const source of revision.sources) {
      const capture = state.captures.find(c => c.id === source.id);
      const keys = source.itemKeys ?? (source.media ? [...(source.note?.trim() ? ["note"] : []), ...source.media.map(m => m.asset_id)] : capture ? captureAssets(capture).map(a => a.itemKey) : []);
      for (const itemKey of keys) {
        const id = assetId({ captureId: source.id, itemKey });
        const set = owners.get(id) ?? new Set<string>();
        set.add(revision.node_id); owners.set(id, set);
      }
    }
  }
  return owners;
}

export function assertFragmentOwnership(state: StoryWorkspace, nodeId: string, sources: StorySource[]) {
  const owners = fragmentAssetOwners(state), seen = new Set<string>();
  for (const source of sources) {
    const capture = state.captures.find(c => c.id === source.id);
    if (!capture) throw Error("Source asset not found");
    if (capture.media.length < capture.expected_media) throw Error("Wait for all original attachments to sync");
    const available = captureAssets(capture);
    const keys = source.itemKeys ?? available.map(a => a.itemKey);
    if (!keys.length) throw Error("Choose source items");
    for (const itemKey of keys) {
      const id = assetId({ captureId: source.id, itemKey });
      if (!available.some(a => a.itemKey === itemKey) || seen.has(id)) throw Error("Invalid source item");
      if ([...(owners.get(id) ?? [])].some(owner => owner !== nodeId)) throw Error("Asset already belongs to a Fragment");
      seen.add(id);
    }
  }
}

/** Ordinary root stacks remain ordinary. All members must be filed in one Assets folder. */
export function fragmentCandidates(phase: Phase, state: StoryWorkspace) {
  if (phase !== "development") return [];
  const stacks = new Map<string, { captureId: string; itemKey: string; folderId: string | null }[]>();
  for (const capture of state.captures) for (const layout of capture.layouts ?? []) {
    if (!layout.parent_stack) continue;
    const members = stacks.get(layout.parent_stack) ?? [];
    members.push({ captureId: capture.id, itemKey: layout.item_key, folderId: layout.folder_id });
    stacks.set(layout.parent_stack, members);
  }
  const owners = fragmentAssetOwners(state);
  return [...stacks].flatMap(([stackId, members]) => {
    const folderId = members[0].folderId;
    if (members.length < 2 || !folderId || members.some(m => m.folderId !== folderId) ||
      !state.folders.some(f => f.id === folderId && f.stage === "assets") ||
      state.nodes.some(n => n.origin_stack_id === stackId) || members.some(m => owners.has(assetId(m)))) return [];
    const sources: StorySource[] = [];
    for (const member of members) {
      let source = sources.find(s => s.id === member.captureId);
      if (!source) { source = { id: member.captureId, itemKeys: [] }; sources.push(source); }
      source.itemKeys!.push(member.itemKey);
    }
    return [{ stackId, folderId, sources }];
  });
}

export function assertFragmentCreation(state: StoryWorkspace, stackId: string, sources: StorySource[]) {
  const candidate = fragmentCandidates("development", state).find(c => c.stackId === stackId);
  if (!candidate) throw Error("File an unassigned stack in an Assets folder first");
  const keys = (refs: StorySource[]) => refs.flatMap(s => (s.itemKeys ?? []).map(itemKey => assetId({ captureId: s.id, itemKey }))).sort();
  if (JSON.stringify(keys(candidate.sources)) !== JSON.stringify(keys(sources))) throw Error("Include every stack member");
}
