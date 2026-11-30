import type { CaptureAsset, CaptureItemLayout, InterviewFolder } from "./types";

export function captureItemKey(captureId: string, itemKey: string): string {
  return `${captureId}:${itemKey}`;
}

/** A refresh must not replace a layout whose local move is still in flight. */
export function reconcileCaptureLayouts(
  incoming: CaptureAsset[],
  previous: CaptureAsset[],
  pendingMoves: ReadonlyMap<string, unknown>,
): CaptureAsset[] {
  const previousById = new Map(
    previous.map((capture) => [capture.id, capture]),
  );
  return incoming.map((capture) => {
    const priorLayouts = previousById.get(capture.id)?.layouts ?? [];
    const layouts = new Map<string, CaptureItemLayout>(
      (capture.layouts ?? []).map((layout) => [layout.item_key, layout]),
    );
    for (const layout of priorLayouts) {
      if (pendingMoves.has(captureItemKey(capture.id, layout.item_key))) {
        layouts.set(layout.item_key, layout);
      }
    }
    return { ...capture, layouts: [...layouts.values()] };
  });
}

export function reconcileFolderLayouts(
  incoming: InterviewFolder[],
  previous: InterviewFolder[],
  pendingMoves: ReadonlyMap<string, unknown>,
): InterviewFolder[] {
  const previousById = new Map(previous.map((folder) => [folder.id, folder]));
  return incoming.map((folder) =>
    pendingMoves.has(folder.id)
      ? (previousById.get(folder.id) ?? folder)
      : folder,
  );
}
