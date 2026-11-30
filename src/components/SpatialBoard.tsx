"use client";

import { BrandWordmark } from "./ui/Brand";
import { fragmentCandidates } from "@/domain/story/ownership";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { createBridge, type BridgeActions } from "@/spatial/bridge";
import markup from "@/spatial/markup";
import { mount } from "@/spatial/mount";
import "@/spatial/spatial.css";
import "@/spatial/fabula.css";
import { useCaptureBoard } from "@/hooks/useCaptureBoard";
import { useStory } from "@/hooks/useStory";
import { draftDocument } from "@/domain/story/draft";
import type { StorySource } from "@/domain/story/types";
import MemoirBook, { type MemoirCover, type MemoirEntrance } from "./memoir/MemoirBook";
import { ensureMemoir } from "@/domain/story/generate";
import { useActiveProjectSession } from "./ProjectGate";
import { createDocumentAccess } from "@/domain/story/document";
import FolderDrawer from "./FolderDrawer";
import Notice from "./ui/Notice";
import { useT } from "@/lib/i18n/LocaleProvider";
import LanguageToggle from "@/lib/i18n/LanguageToggle";
import { attachTranslator } from "@/lib/i18n/domTranslator";
import type { DemoOrganization } from "@/domain/demo/guest";
import type { Phase } from "@/domain/board/types";

export interface SpatialBoardHandle {
  prepareNavigation: ()=>Promise<void>;
  waitForPhase: (phase:Phase)=>Promise<void>;
  organize: (groups: DemoOrganization[], onProgress: (label:string)=>void, showPointer?:boolean) => Promise<void>;
  openStory: (id:string)=>void;
  /** Write the chapters (one per Editing column) and the memoir, then open the book. */
  openMemoir: ()=>Promise<void>;
  /** Close the book if it is open; resolves true when it was. */
  closeMemoir: ()=>Promise<boolean>;
  memoirOpen: ()=>boolean;
  /** Open the folder for this card and bring it into view. */
  reveal: (cardId: string, open?: boolean) => void;
  fit: () => void;
}

interface Props {
  actions: BridgeActions;
  phase: Phase;
  projectTitle: string;
}

type App = ReturnType<typeof mount> & {
  reveal?: (id: string, options?: { open?: boolean }) => void;
  openFolderFor: (id: string) => void;
  fit: () => void;
};

interface ViewProps extends Props {
 captureBoard: ReturnType<typeof useCaptureBoard>;
 story: ReturnType<typeof useStory>;
 ensureStack: (stack:string,title:string,body:string)=>Promise<void>;
 addCharacter: (name:string)=>Promise<void>;
 ephemeral?:boolean;
 /** Take over the header bar's navigation (the guest demo choreographs the stages in between). */
 onStage?: (stage: Phase | "memoir") => void;
 navDisabled?: boolean;
 /** Words on the memoir cover; the guest demo names its fictional family here. */
 cover?: MemoirCover;
}
export const SpatialBoardView = forwardRef<SpatialBoardHandle, ViewProps>(function SpatialBoardView({ actions, phase, projectTitle, captureBoard, story, ensureStack, addCharacter, ephemeral=false, onStage, navDisabled=false, cover }, ref) {
  const projectId=story.projectId;
  const {t,locale}=useT();
  const localeRef=useRef(locale);localeRef.current=locale;
  const translator=useRef<ReturnType<typeof attachTranslator>|null>(null);
  const materializing=useRef(false);
  const attempted=useRef("");
  const [,setPreparing]=useState(false);
  const draftingRef=useRef<{stackId:string;sources:StorySource[]}[]>([]);
  const announceDrafting=()=>window.dispatchEvent(new Event("fabula:captures-changed"));
  const [writing,setWriting]=useState<string|null>(null); // a Plot or the Memoir is being written
  const [actionError, setActionError] = useState("");
  // Guidance ("Move Fragments into this Cell first.") fades on its own; problems with a retry stay until handled.
  useEffect(() => { if (!actionError) return; const timer = window.setTimeout(() => setActionError(""), 5000); return () => window.clearTimeout(timer); }, [actionError]);
  const [showFolders,setShowFolders] = useState(false);
  const [book,setBook] = useState<{id:string;entrance:MemoirEntrance}|null>(null);
  const [bookLeaving,setBookLeaving] = useState(false);
  const bookTimer = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<App | null>(null);
  // The canvas outlives renders; it reads the latest props through these refs.
  const latest = useRef({ actions, phase, projectTitle, captureBoard, story, addCharacter });
  latest.current = { actions, phase, projectTitle, captureBoard, story, addCharacter };

  useEffect(() => {
    if(phase!=="development"||!story.loaded||!captureBoard.canEdit||materializing.current)return;
    const pending=fragmentCandidates(phase, {
      captures:captureBoard.captures, folders:captureBoard.folders,
      nodes:story.nodes, revisions:story.revisions,
    });
    const signature=JSON.stringify(pending);if(!pending.length||attempted.current===signature)return;
    attempted.current=signature;materializing.current=true;setPreparing(true);
    // The stacks wait in the pending area with a loader while their Fragments are written (AI, a placeholder for now).
    draftingRef.current=pending;announceDrafting();
    void (async()=>{
      // Every stack is written at once, as parallel model calls would be; documents are placed in order, each as soon as it and the ones before it are done.
      const drafts=pending.map(({stackId:stack,sources:refs})=>draftDocument({projectId,kind:"fragment",title:`Memory ${stack.slice(0,6)}`,sourceIds:refs.map(r=>r.id),inputs:refs.map(r=>({title:"Original note",body:captureBoard.captures.find(c=>c.id===r.id)?.note||""}))}));
      for(const [index,{stackId:stack}] of pending.entries()){
        const draft=await drafts[index];
        await ensureStack(stack,draft.title||`Memory ${stack.slice(0,6)}`,draft.body);
        await story.refresh(); // the document and its sources arrive together
      }
      setActionError("");
    })().catch(e=>setActionError(e.message)).finally(()=>{materializing.current=false;setPreparing(false);draftingRef.current=[];announceDrafting();});
  },[phase,story.loaded,story.nodes,story.revisions,captureBoard.captures,captureBoard.folders,captureBoard.canEdit,ensureStack,projectId,story.refresh]);

  // A memoir opens as the bound book; every other document opens as paper on the canvas.
  const bookRef = useRef(book);
  bookRef.current = book;
  const open = useRef<(id: string, entrance?: MemoirEntrance) => void>(() => {});
  open.current = (id, entrance = "open") => {
    const node = latest.current.story.nodes.find(n => n.id === id);
    if (node?.kind === "memoir" && node.adopted_revision_id) { clearTimeout(bookTimer.current); setBookLeaving(false); appRef.current?.driftBoard(1); setBook({ id, entrance }); return; }
    appRef.current?.openStory(id);
  };
  const closeBook = (then?: () => void) => {
    clearTimeout(bookTimer.current);
    setBookLeaving(true);
    appRef.current?.driftBoard(0); // the board returns as the book leaves, to the right
    bookTimer.current = window.setTimeout(() => { setBook(null); setBookLeaving(false); then?.(); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 470);
  };
  // Chapters follow the Editing columns. Writing them (and the memoir) is the same for every project.
  const opening = useRef(false);
  const openMemoir = async () => {
    if (opening.current || bookRef.current) return;
    opening.current = true;
    setWriting("Writing your memoir…");
    try {
      const view = () => ({ nodes: latest.current.story.nodes, revisions: latest.current.story.revisions, folders: latest.current.captureBoard.folders });
      const result = await ensureMemoir(
        { read: view, write: payload => latest.current.story.write(payload), refresh: () => latest.current.story.refresh() },
        latest.current.story.projectId,
        { chapter: (n, title) => `${t("Chapter {n}", { n })}: ${title}`, memoir: t("My memoir") }, true);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      setActionError("");
      open.current(result.id, result.bind ? "gather" : "open");
      // The book is already open to read; the remaining chapters are still being written and join it as they land.
      setWriting("Writing the next chapters…");
      void result.done.catch(e => setActionError(e instanceof Error ? e.message : "Memoir not saved")).finally(() => setWriting(null));
      return;
    } catch (e) { setActionError(e instanceof Error ? e.message : "Memoir not saved"); setWriting(null); }
    finally { opening.current = false; }
  };
  const select = (stage: Phase | "memoir") => {
    if (onStage) return onStage(stage);
    if (stage === "memoir") return void openMemoir();
    if (bookRef.current) closeBook(() => actions.setPhase(stage)); else actions.setPhase(stage);
  };
  useEffect(() => { if (bookRef.current) appRef.current?.driftBoard(0); setBook(null); setBookLeaving(false); }, [phase]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.innerHTML = markup;
    const bridge = createBridge({
      createFolder:(theme,x,y)=>latest.current.captureBoard.createFolder(theme,x,y),
      deleteFolder:async id=>{const folder=latest.current.captureBoard.folders.find(f=>f.id===id);if(folder)await latest.current.captureBoard.deleteFolder(folder);},
      ephemeral,
      documents: createDocumentAccess(() => ({ ...latest.current.story, captures: latest.current.captureBoard.captures, canEdit: latest.current.captureBoard.canEdit, ephemeral })),
      canEdit: () => latest.current.captureBoard.canEdit,
      saveNotes: notes => latest.current.captureBoard.saveNotes(notes),
      transcribe: (captureId, itemKey) => latest.current.captureBoard.transcribe(captureId, itemKey),
      saveCaption: latest.current.captureBoard.saveCaption ? (captureId, itemKey, caption) => latest.current.captureBoard.saveCaption!(captureId, itemKey, caption) : undefined,
      canAddCharacter: () => latest.current.captureBoard.canEdit,
      addCharacter: name => latest.current.addCharacter(name),
      actions: () => latest.current.actions,
      phase: () => latest.current.phase,
      projectTitle: () => latest.current.projectTitle,
      captures: () => latest.current.captureBoard.captures,
      stories: () => latest.current.story.nodes,
      revisions: () => latest.current.story.revisions,
      openStory: id => { open.current(id); },
      drafting: () => draftingRef.current,
      createFragment: async (ids, stack) => {
        try {
          if(latest.current.phase!=="development")throw Error("Enter Development first");
          const st=latest.current.story;
          let node=st.nodes.find(n=>n.origin_stack_id===stack);
          if(!node){
            const candidate=fragmentCandidates(latest.current.phase, {...latest.current.captureBoard,nodes:st.nodes,revisions:st.revisions}).find(c=>c.stackId===stack);
            if(!candidate)throw Error("File an unassigned stack in an Assets folder first");
            const refs=candidate.sources;
            const draft=await draftDocument({projectId:st.projectId,kind:"fragment",title:"Memory",sourceIds:ids,inputs:ids.map(id=>({title:"Original note",body:latest.current.captureBoard.captures.find(c=>c.id===id)?.note||""}))});
            node=await st.write({op:"create",id:crypto.randomUUID(),kind:"fragment",title:draft.title||"Memory",body:draft.body,source:draft.source,sources:refs,stackId:stack});
          }
          await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
          appRef.current?.openStory(node.id);
        }catch(e){setActionError(e instanceof Error?e.message:"Fragment not saved");}
      },
      arrangeItems: items => latest.current.captureBoard.arrangeItems(items),
      createPlot: async folderId => {
        try {
          const st = latest.current.story;
          let node = st.nodes.find(n => n.kind === "plot" && n.origin_folder_id === folderId);
          if (!node) {
            const sources = st.nodes.filter(n => n.kind === "fragment" && n.folder_id === folderId && n.adopted_revision_id);
            if (!sources.length) throw new Error("Move Fragments into this Cell first.");
            setWriting("Writing the Plot…");
            const fallbackTitle = latest.current.captureBoard.folders.find(f => f.id === folderId)?.title || "Plot";
            const draft = await draftDocument({ projectId: st.projectId, kind: "plot", title: fallbackTitle, sourceIds: sources.map(n => n.id), nodes: st.nodes, inputs: sources.map(n => ({ title: n.title, body: st.revisions.find(r => r.id === n.adopted_revision_id)?.body || "" })) });
            node = await st.write({ op: "create", id: crypto.randomUUID(), kind: "plot", title: draft.title || fallbackTitle, body: draft.body, source: draft.source, originFolderId: folderId, sources:sources.map(n => ({id:n.id,revisionId:n.adopted_revision_id})) });
          }
          await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
          appRef.current?.openStory(node.id); setActionError("");
        } catch(e) { setActionError(e instanceof Error ? e.message : "Plot not saved"); }
        finally { setWriting(null); }
      },
      moveStory: (...args) => latest.current.story.move(...args),
      folders: () => latest.current.captureBoard.folders,
      moveItem: (...args) => latest.current.captureBoard.moveItem(...args),
      openFolders: () => setShowFolders(true),
      moveFolder: (...args) => latest.current.captureBoard.updateFolder(...args),
    });
    const app = mount(root, bridge) as App;
    appRef.current = app;
    translator.current = attachTranslator(root, localeRef.current);
    return () => {
      translator.current?.destroy();
      translator.current = null;
      app.destroy();
      bridge.dispose();
      appRef.current = null;
    };
  }, []);

  useEffect(() => { translator.current?.setLocale(locale); }, [locale]);

  // The dark mark glides to the current step, so the phases read as one path rather than four tabs.
  const stagesRef = useRef<HTMLElement>(null);
  const [mark, setMark] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const current = stagesRef.current?.querySelector<HTMLElement>("[aria-current=step]");
    setMark(current ? { x: current.offsetLeft, w: current.offsetWidth } : null);
  }, [phase, book, locale]);

  useEffect(() => { window.dispatchEvent(new Event("fabula:captures-changed")); }, [captureBoard.captures, captureBoard.folders, phase, story.nodes, story.revisions]);

  useImperativeHandle(ref, () => ({
    prepareNavigation: async () => {setShowFolders(false);await appRef.current?.prepareNavigation();},
    waitForPhase: async phase => { await appRef.current?.waitForPhase(phase); },
    organize: async (groups,onProgress,showPointer=false) => { setShowFolders(false);await appRef.current?.organizeDemo(groups,onProgress,showPointer); },
    openStory: id => open.current(id),
    openMemoir: () => openMemoir(),
    closeMemoir: () => new Promise<boolean>(resolve => bookRef.current ? closeBook(() => resolve(true)) : resolve(false)),
    memoirOpen: () => !!bookRef.current,
    reveal: (cardId, open = false) => {
      const app = appRef.current;
      if (!app) return;
      app.reveal?.(cardId, { open });
    },
    fit: () => appRef.current?.fit(),
  }), []);

  return <>
    <div ref={rootRef} className="spatial" />
    <div className="board-brand"><BrandWordmark /></div>
    <nav ref={stagesRef} className="floating demo-stages" aria-label={t("Phases")}>
      {mark && <span className="stage-mark" aria-hidden="true" style={{ transform: `translateX(${mark.x}px)`, width: mark.w }} />}
      {(["assets", "development", "editing", "memoir"] as const).map((stage, index) => <button key={stage} disabled={navDisabled} aria-current={(book ? "memoir" : phase) === stage ? "step" : undefined} onClick={() => select(stage)}>{index + 1} · {t(stage === "assets" ? "Assets" : stage === "development" ? "Development" : stage === "editing" ? "Editing" : "Memoir")}</button>)}
    </nav>
    <div className="fb-topbar-end">
      <LanguageToggle className="btn floating" />
    </div>
    {book && <MemoirBook key={book.id} state={{ nodes: story.nodes, revisions: story.revisions, captures: captureBoard.captures }} memoirId={book.id} entrance={book.entrance} leaving={bookLeaving} cover={cover}
      onClose={() => closeBook()} onEdit={() => closeBook(() => appRef.current?.openStory(book.id))} />}
    {writing && <Notice>{t(writing)}</Notice>}
    {actionError && <Notice role="alert">{t(actionError)}</Notice>}
    {story.error && <Notice role="alert">{t(story.error)} <button onClick={() => void story.write().catch(e=>setActionError(e.message))}>{t("Retry saved command")}</button> <button onClick={story.dismiss}>{t("Dismiss command")}</button></Notice>}
    {captureBoard.noteError && <Notice role="alert">{t(captureBoard.noteError)} <button onClick={() => void appRef.current?.retrySave()}>{t("Retry saved command")}</button></Notice>}
    {captureBoard.error && <Notice role="alert">{t(captureBoard.error)} <button onClick={() => void captureBoard.retryArrangement().catch(() => {})}>{t("Retry arrangement")}</button> <button onClick={captureBoard.dismissArrangement}>{t("Reload shared arrangement")}</button></Notice>}
    {showFolders && <FolderDrawer folders={captureBoard.folders} phase={phase} canEdit={captureBoard.canEdit}
      onCreate={theme=>{const point=appRef.current?.themeDropPoint?.()??{x:0,y:0};return captureBoard.createFolder(theme,point.x,point.y);}}
      onEmpty={folder=>appRef.current!.emptyFolder(`folder:${folder.id}`)}
      onDelete={folder=>appRef.current!.emptyFolder(`folder:${folder.id}`,true)}
      onToggle={(folder,visible) => captureBoard.updateFolder(folder.id,folder.version ?? 1,null,null,visible)}
      onReveal={id => appRef.current?.reveal?.(id)} onClose={() => setShowFolders(false)} />}

  </>;
});

const SpatialBoard=forwardRef<SpatialBoardHandle,Props>(function SpatialBoard(props,ref){
 const {client,projectId}=useActiveProjectSession();
 const captureBoard=useCaptureBoard(),story=useStory();
 const ensureStack=async(stack:string,title:string,body:string)=>{const r=await client.rpc("ensure_stack_fragment",{target_project:projectId,stack_id:stack,document_title:title,document_body:body});if(r.error)throw Error(r.error.message);};
 const addCharacter=async(name:string)=>{const r=await client.rpc("add_story_character",{target_project:projectId,character_name:name});if(r.error)throw Error(r.error.message);await captureBoard.refresh();};
 return <SpatialBoardView {...props} ref={ref} captureBoard={captureBoard} story={story} ensureStack={ensureStack} addCharacter={addCharacter}/>;
});
export default SpatialBoard;
