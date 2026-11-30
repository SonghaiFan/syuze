import type { CaptureAsset } from "./types";

/** A capture is an upload envelope; each displayed note/media has its own identity. */
export interface AssetIdentity { captureId: string; itemKey: string }
export type AssetKind = "text" | "image" | "audio" | "video";
export interface Asset extends AssetIdentity {
  title?: string; id: string; kind: AssetKind; text: string; url: string | null; position: number;
  /** Written under a photo, or names a voice note. */
  caption?: string;
  /** Words of a voice note, shown beside the original; never replaces it. */
  transcript?: string;
  capturedAt?: string;
}

export const assetId = ({ captureId, itemKey }: AssetIdentity) => `${captureId}:${itemKey}`;
export const assetCanvasId = (asset: AssetIdentity) => `capture:${assetId(asset)}`;

export function captureAssets(capture: CaptureAsset, includePending = false): Asset[] {
  const media = [...capture.media, ...(includePending ? (capture.pending_media || []).filter(p => !capture.media.some(m => m.asset_id === p.asset_id)).map(p => ({ ...p, url: null })) : [])];
  const items: Asset[] = media.map(m => ({
    id: assetId({ captureId: capture.id, itemKey: m.asset_id }), captureId: capture.id,
    itemKey: m.asset_id, kind: m.kind, text: "", url: m.url, position: m.position,
    caption: "caption" in m ? m.caption : undefined, transcript: "transcript" in m ? m.transcript : undefined, capturedAt: capture.created_at,
  }));
  if (capture.note_asset || capture.note.trim()) items.push({ title: capture.note_asset?.title, id: assetId({ captureId: capture.id, itemKey: "note" }), captureId: capture.id, itemKey: "note", kind: "text", text: capture.note, url: null, position: capture.expected_media, capturedAt: capture.created_at });
  return items;
}
