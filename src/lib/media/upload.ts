import type { SupabaseClient } from "@supabase/supabase-js";
export interface PendingMediaUpload {
  id: string;
  projectId: string;
  kind: "audio" | "image";
  blob: Blob;
  mimeType: string;
  fileName: string;
  title: string;
  capturedAt: string;
  captureContext: Record<string, unknown>;
}

const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const BUCKET = "fabula-assets";

function firstRow<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return value && typeof value === "object" ? value as T : null;
}

async function sha256(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface UploadedMedia {
  id: string;
  kind: "audio" | "image";
  title: string;
  mimeType: string;
  signedUrl: string;
  objectKey: string;
  createdAt: string;
}

export async function uploadPendingMedia(
  client: SupabaseClient,
  projectId: string,
  item: PendingMediaUpload,
): Promise<UploadedMedia> {
  if (item.projectId !== projectId) throw new Error("This upload belongs to a different project. Sign in to the original account to retry it.");
  if (item.blob.size <= 0 || item.blob.size > MAX_MEDIA_BYTES) {
    throw new Error("This file is empty or larger than the 50 MB limit.");
  }
  // Compare container types consistently with Storage, which drops codec parameters.
  // Normalize on retry too, so existing IndexedDB recordings remain recoverable.
  const mimeType = item.mimeType.split(";", 1)[0].trim().toLowerCase();
  const { data: assetData, error: assetError } = await client.rpc("create_asset", {
    target_project: projectId,
    asset_kind: item.kind,
    capture_id: item.id,
    asset_title: item.title,
    context: item.captureContext,
    capture_time: item.capturedAt,
  });
  if (assetError) throw new Error(assetError.message);
  const asset = firstRow<{ id: string; project_id: string; created_at: string; state: string }>(assetData);
  if (!asset?.id) throw new Error("The server did not create a media record.");

  const objectKey = `${projectId}/${asset.id}/original`;
  if (asset.state !== "ready") {
    // Send saved photo-library Files and IndexedDB Blobs through the same binary
    // transport, avoiding the empty multipart uploads observed on iOS.
    const bytes = await item.blob.arrayBuffer();
    if (bytes.byteLength !== item.blob.size || bytes.byteLength === 0) {
      throw new Error("Could not read the saved file. Keep this page open and retry.");
    }
    const { error: uploadError } = await client.storage.from(BUCKET).upload(objectKey, bytes, {
      cacheControl: "3600",
      contentType: mimeType,
      upsert: false,
    });
    // A lost response can leave the immutable object present. Complete still
    // verifies its metadata; all other upload failures remain in the outbox.
    const duplicate = uploadError && (String(uploadError.statusCode) === "409" ||
      (String(uploadError.statusCode) === "400" && /already exists/i.test(uploadError.message)));
    if (uploadError && !duplicate) {
      throw new Error(uploadError.message);
    }
  
    const { error: completeError } = await client.rpc("complete_asset_upload", {
      target_asset: asset.id,
      target_object_key: objectKey,
      file_mime: mimeType,
      file_bytes: item.blob.size,
      file_sha256: await sha256(bytes),
    });
    if (completeError) throw new Error(completeError.message);
  }

  const { data: signed, error: signedError } = await client.storage.from(BUCKET).createSignedUrl(objectKey, 3600);
  if (signedError) throw signedError;
  return {
    id: asset.id,
    kind: item.kind,
    title: item.title,
    mimeType,
    signedUrl: signed.signedUrl,
    objectKey,
    createdAt: asset.created_at,
  };
}
