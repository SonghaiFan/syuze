import type { Phase } from "@/domain/board/types";

export interface InterviewFolder {
  id: string;
  stage: Phase;
  hero_step?: string | null;
  character_id?: string | null;
  character?: {id:string;name:string;position:number} | null;
  step_key: string;
  theme_key?: string | null;
  description?: string;
  title: string;
  position: number;
  x?: number | null;
  y?: number | null;
  is_visible?: boolean;
  version?: number;
}
export interface CaptureMedia {
  id: string;
  asset_id: string;
  position: number;
  kind: "audio" | "image";
  state: string;
  url: string | null;
  /** Optional title of the original, printed under it in the memoir. */
  caption?: string;
  /** Words spoken in an audio original, once transcribed. */
  transcript?: string;
  /**
   * Demo only: the scripted words an audio original will "transcribe" to.
   * TODO(ai): drop this once real transcription fills `transcript`.
   */
  transcript_preset?: string;
}
export interface CaptureAsset {
  id: string;
  folder_id: string | null;
  prompt_id: string | null;
  note: string;
  note_asset?: import("./notes").NoteAsset;
  created_at: string;
  expected_media: number;
  x: number;
  y: number;
  version: number;
  media: CaptureMedia[];
  layouts?: CaptureItemLayout[];
  pending_media?: { asset_id: string; position: number; kind: "audio" | "image"; state: string }[];
}
export interface CaptureDraft {
  id: string;
  projectId: string;
  userId: string;
  folderId: string;
  promptId: string;
  question?: string;
  note: string;
  capturedAt: string;
  submitted: boolean;
  media: { id: string; kind: "audio" | "image"; blob: Blob; fileName: string }[];
}

export interface CaptureItemLayout {
  parent_stack?: string | null; stack_restore?: {x:number;y:number;rotation:number} | null; rotation?: number; z_index?: number;
  capture_id: string;
  item_key: string;
  folder_id: string | null;
  x: number;
  y: number;
  version: number;
}

export interface CaptureArrangement { captureId: string; itemKey: string; version: number; folderId: string | null; x: number; y: number; parentStack: string | null; stackRestore?: {x:number;y:number;rotation:number}; rotation: number; zIndex: number }
