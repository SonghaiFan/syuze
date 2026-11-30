import type { Phase } from "./types";

/** Cells are folders with stage-specific membership, not separate canvas objects. */
export const containerPolicy = {
  assets: { kind: "assets-folder", member: "asset" },
  development: { kind: "development-cell", member: "fragment" },
  editing: { kind: "editing-cell", member: "plot" },
} as const;

export const containerKind = (phase: Phase) => containerPolicy[phase].kind;
export function acceptsStory(phase: Phase, kind: string) {
  return containerPolicy[phase].member === kind;
}
