export type StoryKind = "fragment" | "plot" | "chapter" | "memoir";
export interface StorySource { id: string; itemKeys?: string[]; kind?: string; revisionId?: string; title?: string; note?: string; media?: { asset_id: string; position: number }[] }
export interface StoryNode {
  id: string; origin_stack_id?: string | null; kind: StoryKind; title: string; folder_id: string | null; origin_folder_id: string | null;
  adopted_revision_id: string | null; version: number; x: number; y: number; created_at: string;
}
export interface StoryRevision {
  id: string; node_id: string; body: string; source: "demo" | "human";
  sources: StorySource[]; created_at: string;
}
/** Compile source prose only. Titles live on nodes; editorial guidance is never book content. */
export function demoDocument(kind: StoryKind, _title: string, inputs: { title: string; body: string }[]) {
  return inputs.map(input => {
    const body = input.body.trim();
    // Source documents already carry a title; do not repeat it at every aggregation level.
    return kind === "fragment" ? body : body.replace(/^# [^\n]*(?:\r?\n|$)\s*/, "").trim();
  }).filter(Boolean).join("\n\n");
}
export function sourcesChanged(revision: StoryRevision | undefined, nodes: StoryNode[], node?: StoryNode) {
  if (!revision) return false;
  if (revision.sources.some(s => s.revisionId && nodes.find(n => n.id === s.id)?.adopted_revision_id !== s.revisionId)) return true;
  if (node?.kind === "plot") {
    const members = nodes.filter(n => n.kind === "fragment" && n.folder_id === node.origin_folder_id);
    return members.length !== revision.sources.length || members.some(n => !revision.sources.some(s => s.id === n.id));
  }
  return false;
}
