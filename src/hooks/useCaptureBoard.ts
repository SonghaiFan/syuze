"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveNoteCommand } from "@/domain/capture/note-commands";
import type { NoteWrite, SavedNote } from "@/domain/capture/notes";
import { useActiveProjectSession } from "@/components/ProjectGate";
import type {
  CaptureArrangement,
  CaptureAsset,
  CaptureItemLayout,
  InterviewFolder,
} from "@/domain/capture/types";

import {
  loadCaptureBoard,
  type CaptureMediaUrlCache,
} from "@/lib/capture/loadCaptureBoard";
import {
  captureItemKey,
  reconcileCaptureLayouts,
  reconcileFolderLayouts,
} from "@/domain/capture/reconcile";
import { createSerialQueue } from "@/lib/sync/serialQueue";

export function useCaptureBoard() {
  const { client, projectId, user } = useActiveProjectSession();
  const [folders, setFolders] = useState<InterviewFolder[]>([]);
  const [captures, setCaptures] = useState<CaptureAsset[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState("");
  const cache = useRef<CaptureMediaUrlCache>(new Map());
  const loading = useRef(false);
  const noteWriteEpoch = useRef(0);
  const arranging = useRef(false);
  const arrangeQueue = useRef(createSerialQueue());
  const queuedLayouts = useRef(new Map<string, Promise<CaptureItemLayout[]>>());
  const [arrangementTab] = useState(() => {
    const id =
      sessionStorage.getItem("fabula-story-tab") || crypto.randomUUID();
    sessionStorage.setItem("fabula-story-tab", id);
    return id;
  });
  const arrangementKey = `fabula-arrangement:${projectId}:${user.id}:${arrangementTab}`;
  const folderMoves = useRef(new Map<string, Promise<number>>());
  const moves = useRef(new Map<string, Promise<number>>());
  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    const refreshEpoch = noteWriteEpoch.current;
    try {
      const snapshot = await loadCaptureBoard(client, projectId, cache.current);
      setFolders((previous) => {
        const next = reconcileFolderLayouts(
          snapshot.folders,
          previous,
          folderMoves.current,
        );
        return JSON.stringify(previous) === JSON.stringify(next)
          ? previous
          : next;
      });
      if (!arranging.current && refreshEpoch === noteWriteEpoch.current) {
        setCaptures((previous) => {
          const next = reconcileCaptureLayouts(
            snapshot.captures,
            previous,
            moves.current,
          );
          return JSON.stringify(previous) === JSON.stringify(next)
            ? previous
            : next;
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load captures");
    } finally {
      loading.current = false;
    }
  }, [client, projectId]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const [noteError, setNoteError] = useState("");
  const noteQueue = useRef(createSerialQueue());
  const noteKey = `fabula-notes:${projectId}:${user.id}:${arrangementTab}`;
  const saveNotes = useCallback(
    (notes: NoteWrite[]): Promise<SavedNote[]> => {
      const run = noteQueue.current
        .enqueue(async () => {
          const rows = await saveNoteCommand(
            localStorage,
            noteKey,
            notes,
            async (command) => {
              const result = await client.rpc("save_note_assets", {
                target_project: projectId,
                command_id: command.id,
                notes: command.notes,
              });
              if (result.error) throw Error(result.error.message);
              return result.data as SavedNote[];
            },
          );
          noteWriteEpoch.current++;
          setCaptures((previous) => {
            const next = [...previous];
            for (const row of rows) {
              const old = next.find((c) => c.id === row.capture_id);
              if (old) {
                const index = next.indexOf(old);
                next[index] = { ...old, note: row.body, note_asset: row };
              } else
                next.push({
                  id: row.capture_id,
                  note: row.body,
                  note_asset: row,
                  prompt_id: null,
                  folder_id: row.layout?.folder_id ?? null,
                  x: row.layout?.x ?? 0,
                  y: row.layout?.y ?? 0,
                  version: 1,
                  created_at: new Date().toISOString(),
                  expected_media: 0,
                  media: [],
                  layouts: row.layout ? [row.layout] : [],
                });
            }
            return next;
          });
          setNoteError("");
          return rows;
        })
        .catch((e) => {
          setNoteError(
            e instanceof Error
              ? e.message
              : "Note not saved; local text retained",
          );
          throw e;
        });
      return run;
    },
    [client, projectId, noteKey],
  );
  useEffect(() => {
    if (localStorage.getItem(noteKey)) void saveNotes([]).catch(() => {});
  }, [noteKey, saveNotes]);
  const retryNotes = () => saveNotes([]);
  const moveItem = useCallback(
    (
      id: string,
      key: string,
      version: number,
      folderId: string | null,
      x: number,
      y: number,
    ) => {
      const moveKey = captureItemKey(id, key),
        previous = moves.current.get(moveKey);
      const task = (async () => {
        try {
          const expected = previous ? await previous : version;
          const result = await client.rpc("move_capture_item", {
            target_capture: id,
            target_key: key,
            expected_version: expected,
            target_folder: folderId,
            new_x: x,
            new_y: y,
          });
          if (result.error) throw new Error(result.error.message);
          setCaptures((rows) =>
            rows.map((c) =>
              c.id === id
                ? {
                    ...c,
                    layouts: [
                      ...(c.layouts || []).filter((l) => l.item_key !== key),
                      result.data,
                    ],
                  }
                : c,
            ),
          );
          setError("");
          return Number(result.data.version);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save layout");
          setCaptures((rows) => [...rows]);
          throw e;
        }
      })();
      moves.current.set(moveKey, task);
      const release = () => {
        if (moves.current.get(moveKey) === task) {
          moves.current.delete(moveKey);
          void refresh();
        }
      };
      void task.then(release, release);
      return task;
    },
    [client, refresh],
  );
  useEffect(() => {
    let active = true;
    void client
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .maybeSingle()
      .then(({ data }) => {
        if (active) {
          setCanEdit(data?.role === "owner" || data?.role === "editor");
        }
      });
    return () => {
      active = false;
    };
  }, [client, projectId, user.id]);
  const createFolder = async (themeKey: string, x: number, y: number) => {
    const result = await client.rpc("create_theme_folder", {
      target_project: projectId,
      folder_id: crypto.randomUUID(),
      theme: themeKey,
      new_x: x,
      new_y: y,
    });
    if (result.error) throw Error(result.error.message);
    await refresh();
    return result.data as InterviewFolder;
  };
  const deleteFolder = async (folder: InterviewFolder) => {
    const result = await client.rpc("delete_theme_folder", {
      target_folder: folder.id,
      expected_version: folder.version ?? 1,
    });
    if (result.error) throw Error(result.error.message);
    await refresh();
  };
  const updateFolder = useCallback(
    (
      id: string,
      version: number,
      x: number | null,
      y: number | null,
      visible: boolean | null = null,
    ) => {
      const previous = folderMoves.current.get(id);
      const task = (async () => {
        try {
          const expected = previous ? await previous : version;
          const result = await client.rpc("update_folder_layout", {
            target_folder: id,
            expected_version: expected,
            new_x: x,
            new_y: y,
            show_on_board: visible,
          });
          if (result.error) throw new Error(result.error.message);
          setFolders((rows) =>
            rows.map((folder) =>
              folder.id === id ? { ...folder, ...result.data } : folder,
            ),
          );
          setError("");
          return Number(result.data.version);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save folder");
          setFolders((rows) => [...rows]);
          throw e;
        }
      })();
      folderMoves.current.set(id, task);
      const release = () => {
        if (folderMoves.current.get(id) === task) {
          folderMoves.current.delete(id);
          void refresh();
        }
      };
      void task.then(release, release);
      return task;
    },
    [client, refresh],
  );
  const arrangeItems = useCallback(
    (items: CaptureArrangement[]) => {
      const previous = new Map(
        items.map((i) => {
          const key = captureItemKey(i.captureId, i.itemKey);
          return [key, queuedLayouts.current.get(key)] as const;
        }),
      );
      const task = arrangeQueue.current.enqueue(async () => {
        arranging.current = true;
        try {
          const saved = localStorage.getItem(arrangementKey);
          const nextItems = saved
            ? items
            : await Promise.all(
                items.map(async (item) => {
                  const prior = previous.get(
                    captureItemKey(item.captureId, item.itemKey),
                  );
                  const layout =
                    prior &&
                    (await prior).find(
                      (l) =>
                        l.capture_id === item.captureId &&
                        l.item_key === item.itemKey,
                    );
                  return layout ? { ...item, version: layout.version } : item;
                }),
              );
          const command = saved
            ? JSON.parse(saved)
            : { id: crypto.randomUUID(), items: nextItems };
          localStorage.setItem(arrangementKey, JSON.stringify(command));
          const result = await client.rpc("arrange_capture_items", {
            target_project: projectId,
            command_id: command.id,
            items: command.items,
          });
          if (result.error) throw new Error(result.error.message);
          localStorage.removeItem(arrangementKey);
          const layouts = result.data as CaptureItemLayout[];
          setCaptures((rows) =>
            rows.map((c) => ({
              ...c,
              layouts: [
                ...(c.layouts || []).filter(
                  (l) =>
                    !layouts.some(
                      (n) => n.capture_id === c.id && n.item_key === l.item_key,
                    ),
                ),
                ...layouts.filter((l) => l.capture_id === c.id),
              ],
            })),
          );
          setError("");
          if (saved && items.length)
            throw new Error(
              "Previous arrangement recovered. Please repeat your latest move.",
            );
          return layouts;
        } catch (e) {
          setError(
            e instanceof Error
              ? e.message
              : "Stack not saved; local command retained",
          );
          throw e;
        } finally {
          arranging.current = false;
          void refresh();
        }
      });
      for (const item of items)
        queuedLayouts.current.set(
          captureItemKey(item.captureId, item.itemKey),
          task,
        );
      const release = () => {
        for (const item of items) {
          const key = captureItemKey(item.captureId, item.itemKey);
          if (queuedLayouts.current.get(key) === task)
            queuedLayouts.current.delete(key);
        }
      };
      void task.then(release, release);
      return task;
    },
    [arrangementKey, client, projectId, refresh],
  );
  useEffect(() => {
    if (localStorage.getItem(arrangementKey))
      void arrangeItems([]).catch(() => {});
  }, [arrangementKey, arrangeItems]);
  const retryArrangement = () => arrangeItems([]);
  const dismissArrangement = () => {
    localStorage.removeItem(arrangementKey);
    setError("");
    void refresh();
  };
  // TODO(ai): request_transcription(asset, request_id), then read the adopted asset_annotations(kind='transcript').
  // Until project AI is connected a real recording has no transcript source, so the board reports "unavailable".
  const transcribe = useCallback(
    async (_captureId: string, _itemKey: string): Promise<string | null> =>
      null,
    [],
  );
  // TODO(captions): persist as asset_annotations(kind='caption') once a write RPC exists; real captions are read-only for now.
  const saveCaption = undefined as
    | ((captureId: string, itemKey: string, caption: string) => Promise<void>)
    | undefined;
  return {
    createFolder,
    deleteFolder,
    folders,
    captures,
    error,
    noteError,
    saveNotes,
    retryNotes,
    arrangeItems,
    retryArrangement,
    dismissArrangement,
    moveItem,
    updateFolder,
    canEdit,
    refresh,
    transcribe,
    saveCaption,
  };
}
