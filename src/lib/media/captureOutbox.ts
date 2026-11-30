import type { CaptureDraft } from "@/domain/capture/types";

const DB = "fabula-capture-outbox";
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("captures", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Could not open local capture storage."));
  });
}
export async function putCapture(draft: CaptureDraft) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("captures", "readwrite");
      tx.objectStore("captures").put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(new Error("Could not save on this device. Keep this page open and try again."));
    });
  } finally { db.close(); }
}
export async function listCaptures(projectId: string, userId: string) {
  const db = await database();
  try {
    return await new Promise<CaptureDraft[]>((resolve, reject) => {
      const request = db.transaction("captures").objectStore("captures").getAll();
      request.onsuccess = () => resolve((request.result as CaptureDraft[]).filter(d => d.projectId === projectId && d.userId === userId).sort((a,b) => a.capturedAt.localeCompare(b.capturedAt)));
      request.onerror = () => reject(new Error("Could not read local captures."));
    });
  } finally { db.close(); }
}
export async function deleteCapture(id: string) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("captures", "readwrite");
      tx.objectStore("captures").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(new Error("Could not clear synced capture."));
    });
  } finally { db.close(); }
}
