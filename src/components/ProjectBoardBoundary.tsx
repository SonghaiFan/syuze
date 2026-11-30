"use client";

import Notice, { NoticeProvider } from "./ui/Notice";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useWhiteboardStore } from "@/lib/store";
import { useActiveProjectSession } from "./ProjectGate";
import { canonicalBoard, boardFingerprint, type BoardEnvelope, type PersistentBoard } from "@/domain/board/persistence";
import { downloadBoard } from "@/domain/board/persistence";
import { useT } from "@/lib/i18n/LocaleProvider";

interface PendingBoardCommand { id: string; version: number; document: PersistentBoard }
interface LocalDraft { base: BoardEnvelope; document: PersistentBoard; command?: PendingBoardCommand }

function currentDocument(): PersistentBoard {
  const state = useWhiteboardStore.getState();
  return canonicalBoard({ ...state, schemaVersion: 2 });
}

export default function ProjectBoardBoundary({ identity, children }: { identity: string; children: ReactNode }) {
  const { client, projectId, user } = useActiveProjectSession();
  const { t } = useT();
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading shared board…");
  const [conflict, setConflict] = useState(false);
  const [readonly, setReadonly] = useState(false);
  const reloadShared = useRef<() => Promise<void>>(async () => {});
  const retry = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let active = true, applying = false, busy = false, dirty = false, blocked = false;
    let canWrite = false;
    let base: BoardEnvelope | null = null;
    let lastApplied: PersistentBoard | null = null;
    let pending: PendingBoardCommand | undefined;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const tabId = sessionStorage.getItem("fabula-board-tab") || crypto.randomUUID();
    sessionStorage.setItem("fabula-board-tab", tabId);
    const key = `fabula-board-draft:${identity}:${tabId}`;
    let unsubscribe: (() => void) | undefined;

    const keepDraft = () => {
      if (!base) return;
      try { localStorage.setItem(key, JSON.stringify({ base, document: currentDocument(), command: pending } satisfies LocalDraft)); }
      catch { setStatus("Local backup is full. Keep this page open until the board is saved."); }
    };
    const apply = async (document: PersistentBoard) => {
      const before = boardFingerprint(currentDocument());
      const hydrated = canonicalBoard(document);
      if (!active || boardFingerprint(currentDocument()) !== before) return false;
      lastApplied = hydrated;
      applying = true;
      useWhiteboardStore.setState({items:hydrated.items});
      applying = false;
      return true;
    };
    const read = async (): Promise<BoardEnvelope> => {
      const result = await client.rpc("read_spatial_board", { target_project: projectId });
      if (result.error) throw new Error(result.error.message);
      return result.data as BoardEnvelope;
    };
    const hasTransientEdit=()=>!!window.document.querySelector('.spatial [contenteditable="true"]:focus,.spatial dialog[open]');
    async function save() {
      if (!active || busy || !base || !canWrite || blocked || (!dirty && !pending)) return;
      busy = true;
      const document = currentDocument();
      pending ||= { id: crypto.randomUUID(), version: base.version, document };
      const sent = pending;
      keepDraft();
      setStatus("Saving board…");
      try {
        const result = await client.rpc("save_spatial_board", { target_project: projectId, expected_version: sent.version, command_id: sent.id, document: sent.document });
        if (!active) return;
        if (result.error) {
          if (result.error.code === "40001") { blocked = true; setConflict(true); setStatus("This board changed on another device. Your edits are kept here."); }
          else setStatus(`Board not saved: ${result.error.message}. Local draft kept.`);
          return;
        }
        const unchanged = boardFingerprint(currentDocument()) === boardFingerprint(sent.document);
        base = result.data as BoardEnvelope;
        pending = undefined;
        if (unchanged) {
          const applied = await apply(base.document);
          dirty = !applied;
          if (applied) { localStorage.removeItem(key); setStatus("Board saved"); }
          else keepDraft();
        }
        else {
          // Preserve edits made while the command was in flight.
          const latest = currentDocument();
          await apply(latest); dirty = true; keepDraft();
        }
      } catch { if (active) setStatus("Offline or unavailable. Board edits are kept on this device."); }
      finally { busy = false; if (active && dirty && !blocked) saveTimer = setTimeout(() => void save(), 1500); }
    }
    retry.current = async () => { if (!base) await initialize(); else await save(); };
    reloadShared.current = async () => {
      try {
        const remote = await read();
        if (!active) return;
        pending = undefined; dirty = false; blocked = false; base = remote;
        await apply(remote.document); localStorage.removeItem(key); setConflict(false); setStatus("Shared board loaded");
      } catch { setStatus("Could not load shared board. Local edits are still kept."); }
    };
    async function initialize() {
      try {
        const [remote, membership] = await Promise.all([read(), client.from("project_members").select("role").eq("project_id", projectId).eq("user_id", user.id).is("revoked_at", null).single()]);
        if (!active) return;
        canWrite = ["owner", "editor"].includes(membership.data?.role || "") && window.location.pathname === "/desktop";
        setReadonly(!canWrite && window.location.pathname === "/desktop");
        base = remote;
        let draft: LocalDraft | null = null;
        try { draft = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* keep corrupt data for manual recovery */ }
        if (canWrite && draft?.base && draft.document) {
          base = draft.base; pending = draft.command; dirty = true;
          await apply(draft.document);
          if (!pending && remote.version !== base.version) { blocked = true; setConflict(true); }
          setStatus(blocked ? "The shared board changed while you were away. Your draft is kept here." : "Restored local edits; syncing…");
        } else { await apply(remote.document); setStatus(canWrite ? "Board saved" : "Shared board connected"); }
        if (!active) return;
        setReady(true);
        unsubscribe?.();
        unsubscribe = useWhiteboardStore.subscribe(() => {
          if (applying || !base) return;
          if (!canWrite) {
            if (lastApplied && boardFingerprint(currentDocument()) !== boardFingerprint(lastApplied)) {
              applying = true; useWhiteboardStore.setState(lastApplied); applying = false;
              setStatus("Read only: an owner or editor can change the board.");
            }
            return;
          }
          dirty = boardFingerprint(currentDocument()) !== boardFingerprint(base.document);
          if (!dirty && !pending) return;
          keepDraft();
          if (!blocked) { setStatus("Unsaved changes…"); clearTimeout(saveTimer); saveTimer = setTimeout(() => void save(), 600); }
        });
        if (dirty) void save();
      } catch { if (active) setStatus("Could not load shared board. Check the connection and retry."); }
    }
    const poll = async () => {
      if (!active || busy || !base || hasTransientEdit()) return;
      if (dirty || pending) { if (!blocked) void save(); return; }
      busy = true;
      try {
        const head = await client.from("spatial_boards").select("version").eq("project_id", projectId).single();
        if (head.error) throw new Error("Could not check board version");
        if (head.data.version === base.version) return;
        const remote = await read();
        if (!active || dirty || hasTransientEdit()) return;
        if (remote.version !== base.version) {
          if (await apply(remote.document)) base = remote;
        }
      } catch { /* Retain last confirmed state; reconnect polling will catch up. */ }
      finally { busy = false; }
    };
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty || pending) { keepDraft(); event.preventDefault(); } };
    const onOnline = () => { void (dirty || pending ? save() : poll()); };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("online", onOnline);
    window.addEventListener("fabula:board-changed", onOnline);
    void initialize();
    const timer = setInterval(() => void poll(), 1500);
    return () => {
      active = false; unsubscribe?.(); clearTimeout(saveTimer); clearInterval(timer);
      window.removeEventListener("beforeunload", beforeUnload); window.removeEventListener("online", onOnline); window.removeEventListener("fabula:board-changed", onOnline);
      useWhiteboardStore.setState(useWhiteboardStore.getInitialState(), true);
    };
  }, [client, identity, projectId, user.id]);

  // Saving and saved are already said by the board's quiet "Saved" status; only what needs attention gets a notice.
  const quiet = ["Board saved", "Saving board…", "Unsaved changes…", "Shared board connected", "Shared board loaded"].includes(status);
  return <NoticeProvider>
    {ready && children}
    {!quiet && <Notice>
      {t(status)}{readonly && t(" · Read only")}
      {(!ready || status.includes("not saved") || status.includes("Offline")) && <button className="ml-3 text-[var(--accent)] underline" onClick={() => void retry.current()}>{t("Retry sync")}</button>}
      {conflict && <span className="ml-3 inline-flex gap-3">
        <button className="text-[var(--accent)] underline" onClick={async () => downloadBoard(currentDocument())}>{t("Download my edits")}</button>
        <button className="text-[var(--accent)] underline" onClick={() => void reloadShared.current()}>{t("Discard my edits and load shared board")}</button>
      </span>}
    </Notice>}
  </NoticeProvider>;
}
