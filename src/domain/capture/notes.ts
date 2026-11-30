import type { CaptureItemLayout } from "./types";

/** Editable note content is independent of the immutable phone upload envelope. */
export interface NoteAsset {
  capture_id: string;
  title: string;
  body: string;
  version: number;
  presentation: { width?: number; height?: number; color?: string; radiusKind?: number };
}
export interface NoteWrite {
  captureId: string; version: number;
  title: string; body: string; presentation: NoteAsset["presentation"];
  folderId: string | null; x: number; y: number; parentStack: string | null;
  rotation: number; zIndex: number; stackRestore?: { x: number; y: number; rotation: number };
}
export interface SavedNote extends NoteAsset { layout: CaptureItemLayout | null }

export function noteWrite(item: Record<string, any>): NoteWrite {
  return {
    captureId: item.captureId, version: item.noteVersion ?? 0,
    title: item.title, body: item.text,
    presentation: { width: item.width, height: item.height, color: item.color, radiusKind: item.radiusKind },
    folderId: item.folderId?.startsWith("folder:") ? item.folderId.slice(7) : null,
    x: item.x, y: item.y, parentStack: item.parentStack || null, rotation: item.rotation || 0,
    zIndex: item.zIndex || 0, stackRestore: item.stackRestore,
  };
}

export function isNoteAsset(item: Record<string, any>) {
  return item.type === "sticky" && !item.audioUrl && item.noteType !== "voice" && !item.storyReference;
}
