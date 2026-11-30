import { preparedDraft } from "@/domain/demo/blueboat";
import { demoDocument, type StoryKind } from "./types";

export interface DraftInput {
  projectId: string;
  kind: StoryKind;
  /** Used when the draft has no title of its own. */
  title: string;
  /** Ids of what the document is made from (captures for a Fragment, story nodes above that). */
  sourceIds: string[];
  /** The words of each source, in order. */
  inputs: { title: string; body: string }[];
  nodes?: { id: string; title: string }[];
  /** Skip the model's wait (a quick recompile of what is already written). */
  quick?: boolean;
  /** Extra wait, so a run of documents arrives one after another like a stream rather than all at once. */
  extraWait?: number;
}
export interface Draft { title?: string; body: string; source: "demo" }

// How long a model call takes, by what it writes: a base, a little per source, and an uneven tail, so
// results arrive at unpredictable moments the way real ones do.
const WAIT_MS: Record<StoryKind, number> = { fragment: 1100, plot: 1900, chapter: 2300, memoir: 3000 };
function simulatedWait(kind: StoryKind, sources: number, extra: number) {
  const tail = Math.random() < 0.2 ? 1500 + Math.random() * 1500 : Math.random() * 900;
  return new Promise<void>(resolve => setTimeout(resolve, WAIT_MS[kind] + Math.min(sources, 8) * 180 + tail + extra));
}

/**
 * Every generated document (Fragment, Plot, Chapter, Memoir) is drafted here, and only here.
 * TODO(ai): send `inputs` to the model through a server route (the OpenRouter key stays server-side),
 * return source "ai", and fall back to the lines below when AI is off for the project or the call fails.
 * Until then the model is a random timer, then a default: the prepared text of the fictional demo story
 * when the sources match it, otherwise an editable compilation of the sources. No AI is called.
 */
export async function draftDocument(input: DraftInput): Promise<Draft> {
  if (!input.quick) await simulatedWait(input.kind, input.sourceIds.length, input.extraWait ?? 0);
  const preset = await preparedDraft(input.projectId, input.kind, input.sourceIds, input.nodes);
  return { title: preset?.title ?? (input.kind === "plot" ? input.inputs.map(source => source.title).filter(Boolean).join(" · ") : undefined), body: preset?.body ?? demoDocument(input.kind, input.title, input.inputs), source: "demo" };
}
