"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { useActiveProjectSession } from "@/components/ProjectGate";
import type { CaptureDraft, InterviewFolder } from "@/domain/capture/types";
import { deleteCapture, listCaptures, putCapture } from "@/lib/media/captureOutbox";
import { uploadCapture } from "@/lib/media/captureUpload";

export function useCaptureInterview() {
  const { client, projectId, user, projectTitle, onSignOut } = useActiveProjectSession();
  const [folders, setFolders] = useState<InterviewFolder[]>([]);
  const [folderId, setFolderId] = useState("");
  const [prompt, setPrompt] = useState<{ id: string; question: string; source: string } | null>(null);
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const current = useRef<CaptureDraft | null>(null);
  const [pending, setPending] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [recording, setRecording] = useState(false);
  const [supported, setSupported] = useState(false);
  const [localSaved, setLocalSaved] = useState(true);
  const mounted = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const writes = useRef(Promise.resolve());
  const syncLock = useRef(false);
  const captureLock = useRef(false);
  const [questionRetry, setQuestionRetry] = useState(0);

  const refreshPending = useCallback(async () => {
    const rows = await listCaptures(projectId,user.id);
    setPending(rows.filter(d => d.submitted).length);
    return rows;
  }, [projectId,user.id]);
  const retry = useCallback(async () => {
    if (syncLock.current) return;
    syncLock.current = true;
    try {
      const rows = await refreshPending();
      for (const row of rows.filter(d => d.submitted)) {
        try { await uploadCapture(client,row); }
        catch (e) { setMessage(e instanceof Error ? e.message : "Waiting to sync"); }
      }
      const remaining = await refreshPending();
      if (rows.some(d => d.submitted) && !remaining.some(d => d.submitted)) setMessage("Submitted assets synced");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not read saved captures"); }
    finally { syncLock.current = false; }
  },[client,projectId,refreshPending]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = await refreshPending();
        const open = saved.find(d => !d.submitted);
        if (!cancelled && open) { current.current=open; setDraft(open); setFolderId(open.folderId); }
        const initialized = await client.rpc("ensure_interview_folders",{target_project:projectId});
        if (initialized.error) throw new Error(initialized.error.message);
        const [f,p] = await Promise.all([
          client.from("folders").select("id,stage,step_key,theme_key,description,title,position").eq("project_id",projectId).eq("stage","assets").is("deleted_at",null).order("position"),
          client.from("interview_progress").select("folder_id").eq("project_id",projectId).eq("user_id",user.id).maybeSingle(),
        ]);
        if (f.error || p.error) throw new Error("Could not load interview steps. Check your connection and reload.");
        if (!cancelled) { setFolders(f.data || []); setFolderId(open?.folderId || p.data?.folder_id || f.data?.[0]?.id || ""); }
      } catch(e) { if (!cancelled) setMessage(e instanceof Error ? e.message : "Could not load interview"); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled=true; };
  },[client,projectId,user.id,refreshPending]);

  useEffect(() => {
    if (!folderId) return;
    const controller = new AbortController();
    const restored = current.current?.folderId === folderId ? current.current : null;
    setPrompt(restored ? {id:restored.promptId,question:restored.question || "Continue this memory.",source:"saved"} : null);
    void (async () => {
      try {
        const session = await client.auth.getSession();
        const response = await fetch("/api/interview/folder-question",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.data.session?.access_token || ""}`},body:JSON.stringify({folderId}),signal:controller.signal});
        const body = await response.json();
        if (!response.ok || !body.ok) throw new Error("Could not load this folder's question. Tap Retry question.");
        if (!controller.signal.aborted) setPrompt(body.data);
      } catch(e) { if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : "Question unavailable"); }
    })();
    return () => controller.abort();
  },[client,folderId,questionRetry]);

  useEffect(() => {
    mounted.current=true;
    setSupported(window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
    void retry();
    const online=()=>void retry(); window.addEventListener("online",online);
    return () => { mounted.current=false; window.removeEventListener("online",online); const r=recorder.current; if(r){r.onstop=null; if(r.state!=="inactive")r.stop();} stream.current?.getTracks().forEach(t=>t.stop()); window.speechSynthesis?.cancel(); };
  },[retry]);

  useEffect(() => {
    if (!pending) return;
    const resume = () => { if (document.visibilityState === "visible") void retry(); };
    const timer = window.setInterval(resume, 15000);
    document.addEventListener("visibilitychange", resume);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [pending, retry]);

  const persist = useCallback((value: CaptureDraft) => {
    current.current=value; setDraft(value); setLocalSaved(false);
    const operation = writes.current.catch(()=>{}).then(()=>putCapture(value));
    writes.current=operation;
    void operation.then(()=>{ if(current.current===value)setLocalSaved(true); }).catch(e=>setMessage(e.message));
    return operation;
  },[]);
  const base = useCallback((): CaptureDraft => {
    if (current.current) return current.current;
    if (!prompt) throw new Error("Wait for the interview question before adding content.");
    return {id:uuid(),projectId,userId:user.id,folderId,promptId:prompt.id,question:prompt.question,note:"",media:[],capturedAt:new Date().toISOString(),submitted:false};
  },[folderId,prompt,projectId,user.id]);
  const setNote = (note:string) => { if(!busy && !captureLock.current) { try { void persist({...base(),note}).catch(()=>{}); } catch(e) {setMessage((e as Error).message);} } };
  const addMedia = useCallback(async (blob:Blob,kind:"image"|"audio",fileName:string) => {
    if (blob.size<=0 || blob.size>50*1024*1024) throw new Error("Each attachment must be between 1 byte and 50 MB.");
    if (!blob.type.startsWith(`${kind}/`)) throw new Error(`Choose a supported ${kind} file.`);
    if (kind === "image") {
      // Materialize photo-library Files before clearing the input or persisting
      // them, so recovery never depends on an external file handle.
      const bytes = await blob.arrayBuffer();
      if (bytes.byteLength !== blob.size) throw new Error("Could not read this photo. Please select it again.");
      blob = new Blob([bytes], { type: blob.type });
    }
    const value=base();
    if(value.media.length>=20)throw new Error("Save these attachments before adding more.");
    await persist({...value,media:[...value.media,{id:uuid(),kind,blob,fileName}]});
    setMessage("Attachment saved on this device. Add notes or another attachment, then save this asset.");
  },[base,persist]);
  const toggleRecording = async () => {
    if (recorder.current?.state === "recording") {recorder.current.stop(); return;}
    if (captureLock.current || busy || !prompt) return;
    captureLock.current=true; setBusy(true);
    try {
      const s=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!mounted.current){s.getTracks().forEach(t=>t.stop());return;}
      stream.current=s;
      const mime=["audio/mp4","audio/webm;codecs=opus","audio/webm"].find(t=>MediaRecorder.isTypeSupported(t));
      const r=mime?new MediaRecorder(s,{mimeType:mime}):new MediaRecorder(s); recorder.current=r;
      const chunks:BlobPart[]=[];
      r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      r.onstop=()=>{
        setRecording(false); setBusy(true); s.getTracks().forEach(t=>t.stop());
        void addMedia(new Blob(chunks,{type:r.mimeType || "audio/webm"}),"audio",`Recording.${r.mimeType.includes("mp4")?"m4a":"webm"}`)
          .then(() => save(true))
          .catch(e=>setMessage(e.message)).finally(()=>{captureLock.current=false;setBusy(false);});
      };
      r.onerror=()=>{setMessage("Recording failed. Please try again.");s.getTracks().forEach(t=>t.stop());setRecording(false);captureLock.current=false;setBusy(false);};
      r.start(1000); setRecording(true); setBusy(false);
    } catch {setMessage("Microphone access failed. Use HTTPS and allow microphone access, or upload an audio file.");captureLock.current=false;setBusy(false);}
  };
  const save = async (ownsCaptureLock = false) => {
    // Recording and photo selection own the capture lock until their media is
    // durable, then submit that same group without another confirmation step.
    if (!ownsCaptureLock && (captureLock.current || busy)) return;
    const value=current.current;
    if (!value || (!value.note.trim() && !value.media.length)) return;
    captureLock.current=true;setBusy(true);
    try {
      await writes.current.catch(() => {});
      const submitted={...value,submitted:true};
      await putCapture(submitted);
      current.current=null;setDraft(null);setLocalSaved(true);
      setMessage("Asset saved on this device; syncing…");
      await refreshPending(); await retry();
    } catch(e) {setMessage(e instanceof Error?e.message:"Could not save. Keep this page open.");}
    finally {captureLock.current=false;setBusy(false);}
  };
  const addPhotos = async (files: File[]) => {
    if (!files.length || captureLock.current || busy || !prompt) return;
    if ((current.current?.media.length || 0) + files.length > 20) throw new Error("Choose up to 20 attachments at a time.");
    for (const file of files) {
      if (!file.type.startsWith("image/")) throw new Error("Choose a supported image file.");
      if (file.size <= 0 || file.size > 50 * 1024 * 1024) throw new Error("Each photo must be between 1 byte and 50 MB.");
    }
    captureLock.current = true;
    setBusy(true);
    try {
      // Keep a multi-photo selection together and persist every original before
      // submitting. Locking also prevents Next or recording from splitting it.
      for (const file of files) await addMedia(file, "image", file.name);
      await save(true);
    } finally {
      captureLock.current = false;
      setBusy(false);
    }
  };
  const discard = async () => {
    if (busy || recording || captureLock.current || !current.current) return;
    const id=current.current.id;
    setBusy(true);
    try { await writes.current.catch(()=>{}); await deleteCapture(id); current.current=null;setDraft(null);setLocalSaved(true);setMessage("Draft discarded"); }
    catch(e) {setMessage(e instanceof Error?e.message:"Could not discard draft");}
    finally{setBusy(false);}
  };
  const step = async (offset:number) => {
    if (busy || recording || current.current || captureLock.current) return;
    const index=folders.findIndex(f=>f.id===folderId), next=folders[index+offset];
    if(!next)return;
    setBusy(true);
    try { const result=await client.rpc("set_interview_step",{target_folder:next.id}); if(result.error)throw new Error(result.error.message);setFolderId(next.id); }
    catch(e){setMessage(e instanceof Error?e.message:"Could not save progress");}
    finally{setBusy(false);}
  };
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(recording || !localSaved){e.preventDefault();e.returnValue="";}};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[recording,localSaved]);
  return {folders,folderId,prompt,draft,pending,message,busy,loading,recording,supported,localSaved,projectTitle,onSignOut,setNote,addMedia,addPhotos,toggleRecording,save,discard,step,retry,retryQuestion:()=>setQuestionRetry(v=>v+1)};
}
