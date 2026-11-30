import type { SupabaseClient } from "@supabase/supabase-js";
import type { CaptureDraft } from "@/domain/capture/types";
import { uploadPendingMedia } from "./upload";
import { deleteCapture } from "./captureOutbox";

export async function uploadCapture(client: SupabaseClient, draft: CaptureDraft) {
  if (!draft.submitted) throw new Error("Save this capture before syncing.");
  const session = await client.auth.getUser();
  if (session.data.user?.id !== draft.userId) throw new Error("Sign in to the original account to sync this capture.");
  const created = await client.rpc("create_capture", {
    target_project: draft.projectId, capture_id: draft.id, target_prompt: draft.promptId,
    content: draft.note, media_count: draft.media.length, capture_time: draft.capturedAt,
  });
  if (created.error) throw new Error(created.error.message);
  const failures: string[] = [];
  for (const [position, media] of draft.media.entries()) {
    try {
      // The whole capture, including blobs, remains in IndexedDB until all
      // attachments are verified and linked. Each attachment retries independently.
      await uploadPendingMedia(client, draft.projectId, {
        id: media.id, projectId: draft.projectId, kind: media.kind, blob: media.blob,
        mimeType: media.blob.type, fileName: media.fileName, title: media.fileName,
        capturedAt: draft.capturedAt, captureContext: { media_position: position, capture_id: draft.id, prompt_id: draft.promptId, folder_id: draft.folderId },
      });
      const linked = await client.rpc("attach_capture_media", { target_capture: draft.id, media_capture_id: media.id, media_position: position });
      if (linked.error) throw new Error(linked.error.message);
    } catch (error) { failures.push(error instanceof Error ? error.message : "Upload unavailable"); }
  }
  if (failures.length) throw new Error(`${failures.length} attachment(s) waiting to sync. ${failures[0]} Your capture remains on this device.`);
  await deleteCapture(draft.id);
}
