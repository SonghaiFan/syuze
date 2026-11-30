import type { SupabaseClient } from "@supabase/supabase-js";
import type { NoteAsset } from "@/domain/capture/notes";
import type {
  CaptureAsset,
  CaptureMedia,
  CaptureItemLayout,
  InterviewFolder,
} from "@/domain/capture/types";

type CaptureRow = Omit<
  CaptureAsset,
  "media" | "layouts" | "pending_media" | "note_asset"
>;
interface MediaAsset {
  kind: CaptureMedia["kind"];
  state: string;
  asset_files: { object_key: string; variant: string; state: string }[];
}
interface MediaRow {
  id: string;
  capture_id: string;
  asset_id: string;
  position: number;
  assets: MediaAsset | MediaAsset[] | null;
}
interface PendingAsset {
  id: string;
  kind: string;
  state: string;
  capture_context: { capture_id?: string; media_position?: number } | null;
}

interface CachedMediaUrl {
  url: string;
  expires: number;
}
export type CaptureMediaUrlCache = Map<string, CachedMediaUrl>;
export interface CaptureBoardSnapshot {
  folders: InterviewFolder[];
  captures: CaptureAsset[];
}

/** Load persisted capture data and resolve verified original media for the board. */
export async function loadCaptureBoard(
  client: SupabaseClient,
  projectId: string,
  cache: CaptureMediaUrlCache,
): Promise<CaptureBoardSnapshot> {
  const initialized = await client.rpc("ensure_development_table", {
    target_project: projectId,
  });
  if (initialized.error) throw new Error(initialized.error.message);
  const [
    foldersResult,
    capturesResult,
    mediaResult,
    layoutsResult,
    pendingAssetsResult,
    notesResult,
  ] = await Promise.all([
    client
      .from("folders")
      .select(
        "id,stage,step_key,theme_key,description,title,position,x,y,is_visible,version,hero_step,character_id,character:story_characters(id,name,position)",
      )
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("position")
      .returns<InterviewFolder[]>(),
    client
      .from("capture_assets")
      .select(
        "id,folder_id,prompt_id,note,created_at,expected_media,x,y,version",
      )
      .eq("project_id", projectId)
      .order("created_at")
      .returns<CaptureRow[]>(),
    client
      .from("capture_media")
      .select(
        "id,capture_id,asset_id,position,assets(kind,state,asset_files(object_key,variant,state))",
      )
      .eq("project_id", projectId)
      .order("position")
      .returns<MediaRow[]>(),
    client
      .from("capture_item_layouts")
      .select(
        "capture_id,item_key,folder_id,x,y,version,parent_stack,stack_restore,rotation,z_index",
      )
      .eq("project_id", projectId)
      .returns<CaptureItemLayout[]>(),
    client
      .from("assets")
      .select("id,kind,state,capture_context")
      .eq("project_id", projectId)
      .not("capture_context->>capture_id", "is", null)
      .returns<PendingAsset[]>(),
    client
      .from("note_assets")
      .select("capture_id,title,body,version,presentation")
      .eq("project_id", projectId)
      .returns<NoteAsset[]>(),
  ]);
  if (
    foldersResult.error ||
    capturesResult.error ||
    mediaResult.error ||
    pendingAssetsResult.error ||
    layoutsResult.error ||
    notesResult.error
  )
    throw new Error(
      foldersResult.error?.message ||
        capturesResult.error?.message ||
        mediaResult.error?.message ||
        pendingAssetsResult.error?.message ||
        layoutsResult.error?.message ||
        notesResult.error?.message,
    );
  const layouts = layoutsResult.data ?? [];
  const linked = new Set((mediaResult.data || []).map((row) => row.asset_id));
  const pending = new Map<string, NonNullable<CaptureAsset["pending_media"]>>();
  for (const row of pendingAssetsResult.data || []) {
    if (linked.has(row.id) || (row.kind !== "audio" && row.kind !== "image"))
      continue;
    const id = row.capture_context?.capture_id;
    if (typeof id !== "string") continue;
    const list = pending.get(id) || [];
    list.push({
      asset_id: row.id,
      position: Number(row.capture_context?.media_position ?? list.length),
      kind: row.kind,
      state: row.state,
    });
    pending.set(id, list);
  }
  const grouped = new Map<string, CaptureMedia[]>();
  await Promise.all(
    (mediaResult.data || []).map(async (row) => {
      const asset = Array.isArray(row.assets) ? row.assets[0] : row.assets;
      if (!asset) return;
      const file = asset.asset_files?.find(
        (file) => file.variant === "original" && file.state === "verified",
      );
      const url = file
        ? await resolveMediaUrl(client, cache, file.object_key)
        : null;
      const list = grouped.get(row.capture_id) || [];
      list.push({
        id: row.id,
        asset_id: row.asset_id,
        position: row.position,
        kind: asset.kind,
        state: asset.state,
        url,
      });
      grouped.set(row.capture_id, list);
    }),
  );
  for (const media of grouped.values())
    media.sort((a, b) => a.position - b.position);

  const notesByCapture = new Map(
    (notesResult.data ?? []).map((note) => [note.capture_id, note]),
  );
  const layoutsByCapture = new Map<string, CaptureItemLayout[]>();
  for (const layout of layouts) {
    const group = layoutsByCapture.get(layout.capture_id) ?? [];
    group.push(layout);
    layoutsByCapture.set(layout.capture_id, group);
  }
  return {
    folders: foldersResult.data ?? [],
    captures: (capturesResult.data ?? []).map((row) => {
      const note = notesByCapture.get(row.id);
      return {
        ...row,
        ...(note ? { note: note.body, note_asset: note } : {}),
        media: grouped.get(row.id) ?? [],
        pending_media: pending.get(row.id) ?? [],
        layouts: layoutsByCapture.get(row.id) ?? [],
      };
    }),
  };
}

const MEDIA_URL_LIFETIME_SECONDS = 3600;
const MEDIA_URL_CACHE_LIFETIME_MS = 55 * 60 * 1000;

async function resolveMediaUrl(
  client: SupabaseClient,
  cache: CaptureMediaUrlCache,
  objectKey: string,
): Promise<string | null> {
  const cached = cache.get(objectKey);
  if (cached && cached.expires > Date.now()) return cached.url;

  const { data } = await client.storage
    .from("fabula-assets")
    .createSignedUrl(objectKey, MEDIA_URL_LIFETIME_SECONDS);
  if (!data) return null;

  cache.set(objectKey, {
    url: data.signedUrl,
    expires: Date.now() + MEDIA_URL_CACHE_LIFETIME_MS,
  });
  return data.signedUrl;
}
