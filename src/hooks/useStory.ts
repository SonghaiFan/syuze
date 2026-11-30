"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useActiveProjectSession } from "@/components/ProjectGate";
import type { StoryNode, StoryRevision } from "@/domain/story/types";

import { createSerialQueue } from "@/lib/sync/serialQueue";

export function useStory() {
  const { client, projectId, user } = useActiveProjectSession();
  const [nodes, setNodes] = useState<StoryNode[]>([]);
  const [revisions, setRevisions] = useState<StoryRevision[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [tabId] = useState(() => {
    const id =
      sessionStorage.getItem("fabula-story-tab") || crypto.randomUUID();
    sessionStorage.setItem("fabula-story-tab", id);
    return id;
  });
  const key = `fabula-story-command:${projectId}:${user.id}:${tabId}`;
  const busy = useRef(false),
    reading = useRef(false);
  const moveQueue = useRef(createSerialQueue());
  const moves = useRef(new Map<string, Promise<StoryNode>>());
  const refresh = useCallback(async () => {
    if (reading.current || busy.current) return;
    reading.current = true;
    try {
      const [n, r] = await Promise.all([
        client
          .from("story_nodes")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at"),
        client
          .from("story_revisions")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at"),
      ]);
      if (n.error || r.error)
        throw new Error(n.error?.message || r.error?.message);
      if (!busy.current) {
        setLoaded(true);
        setNodes((old) =>
          JSON.stringify(old) === JSON.stringify(n.data)
            ? old
            : (n.data as StoryNode[]),
        );
        setRevisions((old) =>
          JSON.stringify(old) === JSON.stringify(r.data)
            ? old
            : (r.data as StoryRevision[]),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load stories");
    } finally {
      reading.current = false;
    }
  }, [client, projectId]);
  useEffect(() => {
    setPending(!!localStorage.getItem(key));
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [key, refresh]);
  const write = useCallback(
    async (payload?: Record<string, unknown>): Promise<StoryNode> => {
      if (busy.current)
        throw new Error("A story save is in progress. Please retry.");
      busy.current = true;
      try {
        const saved = localStorage.getItem(key);
        if (saved && payload)
          throw new Error(
            "Retry or dismiss the previous pending command first. Your editor draft is retained.",
          );
        const command = saved
          ? JSON.parse(saved)
          : { id: crypto.randomUUID(), payload };
        if (!command.payload) throw new Error("No command to retry");
        localStorage.setItem(key, JSON.stringify(command));
        setPending(true);
        const result = await client.rpc("write_story", {
          target_project: projectId,
          command_id: command.id,
          payload: command.payload,
        });
        if (result.error) throw new Error(result.error.message);
        localStorage.removeItem(key);
        setPending(false);
        setError("");
        setNodes((rows) => [
          ...rows.filter((n) => n.id !== result.data.id),
          result.data,
        ]);
        return result.data as StoryNode;
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Story not saved; draft retained",
        );
        throw e;
      } finally {
        busy.current = false;
        void refresh();
      }
    },
    [client, key, projectId, refresh],
  );
  const move = (
    id: string,
    version: number,
    folderId: string | null,
    x: number,
    y: number,
  ) => {
    const previous = moves.current.get(id);
    const task = moveQueue.current.enqueue(async () => {
      const expected = previous ? (await previous).version : version;
      return write({ op: "move", id, version: expected, folderId, x, y });
    });
    moves.current.set(id, task);
    const release = () => {
      if (moves.current.get(id) === task) moves.current.delete(id);
    };
    void task.then(release, release);
    return task.then((node) => node.version);
  };
  const dismiss = () => {
    localStorage.removeItem(key);
    setPending(false);
    setError("");
    void refresh();
  };
  return {
    projectId,
    loaded,
    nodes,
    revisions,
    error,
    pending,
    write,
    move,
    refresh,
    dismiss,
    draftKey: `fabula-story-draft:${projectId}:${user.id}:${tabId}`,
  };
}
export type StoryState = ReturnType<typeof useStory>;
