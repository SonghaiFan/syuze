import {assetFolderPosition} from "@/domain/capture/themes";
import { isNoteAsset, noteWrite, type NoteWrite, type SavedNote } from "@/domain/capture/notes";
import { captureAssets, assetCanvasId } from "@/domain/capture/assets";
import { resolveAttachments } from "@/domain/story/references";
import { containerKind } from "@/domain/board/containers";
import { DOCUMENT_SIZE } from "./model.js";
import { assetCardModel, attachmentCardModel, documentCardModel, voiceHeight } from "./card-model.js";
import type { createDocumentAccess } from "@/domain/story/document";
import type { StoryNode, StoryRevision, StorySource } from "@/domain/story/types";
import type { CaptureArrangement, CaptureAsset, CaptureItemLayout, InterviewFolder } from "@/domain/capture/types";
import { useWhiteboardStore } from "@/lib/store";
import { canonicalBoard, type SpatialItem } from "@/domain/board/persistence";
import type { Phase } from "@/domain/board/types";

// Spatial items persist directly; protected originals are projected from capture storage.
export interface BridgeActions {
  qr: () => void;
  feed: () => void;
  library: () => void;
  exportBackup: () => void;
  signOut: () => void;
  setPhase: (phase: Phase) => void;
}

export interface BridgeOptions {
  createFolder?: (theme:string,x:number,y:number)=>Promise<unknown>;
  deleteFolder?: (id:string)=>Promise<unknown>;
  canEdit?: () => boolean;
  saveNotes?: (notes: NoteWrite[]) => Promise<SavedNote[]>;
  /** Words of a voice original; null when nothing can transcribe it (yet). */
  transcribe?: (captureId: string, itemKey: string) => Promise<string | null>;
  /** Absent when captions cannot be saved; photos then show theirs read-only. */
  saveCaption?: (captureId: string, itemKey: string, caption: string) => Promise<void>;
  documents?: ReturnType<typeof createDocumentAccess>;
  canAddCharacter?: () => boolean;
  addCharacter?: (name: string) => Promise<void>;
  ephemeral?: boolean;
  actions: () => BridgeActions;
  phase: () => Phase;
  projectTitle: () => string;
  captures: () => CaptureAsset[];
  folders: () => InterviewFolder[];
  stories: () => StoryNode[];
  revisions: () => StoryRevision[];
  openStory: (id: string) => void;
  /** Stacks whose Fragment is being written right now (AI, a placeholder): shown in the pending area with a loader. */
  drafting?: () => { stackId: string; sources: StorySource[] }[];
  createFragment: (captureIds: string[], stackId?: string, sources?: {id:string;itemKeys:string[]}[]) => void;
  createPlot?: (folderId: string) => void;
  arrangeItems?: (items: CaptureArrangement[]) => Promise<CaptureItemLayout[]>;
  moveStory: (id: string, version: number, folderId: string | null, x: number, y: number) => Promise<number>;
  openFolders: () => void;
  moveFolder: (id: string, version: number, x: number, y: number) => Promise<number>;
  moveItem: (id: string, key: string, version: number, folderId: string | null, x: number, y: number) => Promise<number>;
}

const PHASES: { id: Phase; label: string }[] = [
  { id: "assets", label: "Assets" },
  { id: "development", label: "Development · Fragments" },
  { id: "editing", label: "Editing · Plots" },
];

// Sources stacked under a document share its centre, not its top edge.
type StackSource = { kind: string; transcript?: string };
// A source that is itself a document (a Plot's Fragments) is document-sized, so it lies exactly under its Plot.
const stackWidth = (reference: StackSource) => reference.kind === "document" ? DOCUMENT_SIZE.width : 240;
const stackHeight = (reference: StackSource) => reference.kind === "document" ? DOCUMENT_SIZE.height : reference.kind === "audio" ? voiceHeight(reference.transcript) : 190;
const stackInset = { x: (reference: StackSource) => (DOCUMENT_SIZE.width - stackWidth(reference)) / 2, y: (reference: StackSource) => (DOCUMENT_SIZE.height - stackHeight(reference)) / 2 };

const IMAGE_MAX = 240;
const NOTE_W = 180;
const NOTE_H = 132;
const HOME = "home";

type DocItem = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const positionOf = (folder: InterviewFolder) => folder.stage === "development" || folder.stage === "editing"
  ? {x:400+(folder.position%(folder.stage === "editing" ? 9 : 14))*360,y:180+(folder.character?.position ?? Math.floor(folder.position/14))*420}
  : assetFolderPosition(folder);

// Originals that nobody has placed yet wait in an inbox left of the folders, three across, in the order they arrived,
// rather than all landing on one spot. (-360,0) is where a new capture starts.
const INBOX = { columns: 3, width: 280, height: 240, x: -980 };
const unplaced = (capture: CaptureAsset) => (capture.x === -360 || capture.x === 0) && capture.y === 0;

export function createBridge(options: BridgeOptions) {
  const store = useWhiteboardStore;
  const sizes = new Map<string, { w: number; h: number }>();
  const synced = new Map<string, string>();
  const listeners = new Set<() => void>();
  let applying = false;
  let disposed = false;

  const sizeOf = (src: string) => {
    const known = sizes.get(src);
    if (known) return known;
    sizes.set(src, { w: 0, h: 0 }); // pending
    const img = new Image();
    img.onload = () => {
      if (disposed) return;
      sizes.set(src, { w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
      listeners.forEach((l) => l());
    };
    img.src = src;
    return sizes.get(src)!;
  };
  const aspect = (src: string, fallback: number) => {
    const s = sizeOf(src);
    return s.w && s.h ? s.w / s.h : fallback;
  };

  function read() {
    const s = store.getState();
    const items: DocItem[] = [];
    const tableStage=options.phase(), columns=tableStage==="editing"?9:14;
    const developmentTable = tableStage !== "assets" ? options.folders().filter(f=>f.stage===tableStage && f.is_visible!==false).map(f=>({...positionOf(f),stage:tableStage,column:f.position%columns,row:f.character?.position??Math.floor(f.position/columns),step:f.title,character:f.character?.name||(tableStage==="editing"?"主线":"Hero #1")})) : [];
    let z = 0;
    const base = (id: string, type: string, x: number, y: number, width: number, height: number, extra: DocItem = {}): DocItem => ({
      id, type, x, y, width, height, rotation: 0, zIndex: z++, color: "neutral", radiusKind: 1,
      canvasId: HOME, folderId: null, parentStack: null, title: "", text: "", ...extra,
    });
    const stageFolders = options.folders().filter(f => f.stage === options.phase());
    for (const item of s.items) {
      if(options.phase()!=="assets"||item.type==="sticky")continue;
      const folder=stageFolders.find(f=>`folder:${f.id}`===item.folderId);
      const hidden=folder?.is_visible===false,origin=folder?positionOf(folder):{x:0,y:0};
      items.push({...item,...(hidden?{folderId:null,x:item.x+origin.x,y:item.y+origin.y}:{})});
    }
    for (const folder of stageFolders.filter(folder=>folder.is_visible !== false)) {
      const origin=positionOf(folder);
      items.push(base(`folder:${folder.id}`, "folder", origin.x, origin.y, folder.stage !== "assets" ? 320 : 260, folder.stage !== "assets" ? 360 : 200, {
        containerKind: containerKind(folder.stage), title: folder.stage === "development" ? `${folder.character?.name || "Hero #1"} · ${folder.title}` : `${folder.position + 1}. ${folder.title}`, developmentCell: folder.stage !== "assets", editingCell: folder.stage === "editing", locked: true, domainFolderId: folder.id, folderVersion: folder.version ?? 1,
      }));
    }
    let inbox = 0;
    if (options.phase() === "assets") for (const capture of options.captures()) {
      for (const asset of captureAssets(capture, true)) {
        const entry={...asset,key:asset.itemKey};
        const layout=capture.layouts?.find(l=>l.item_key===entry.key);
        const folder = stageFolders.find(f => f.id === (layout?layout.folder_id:capture.folder_id));
        const hidden=folder?.is_visible===false,origin=folder?positionOf(folder):{x:0,y:0};
        const ratio=entry.kind==="image"&&entry.url?aspect(entry.url,4/3):4/3;
        const slot=!layout&&!folder&&unplaced(capture)?inbox++:-1;
        items.push(base(assetCanvasId(asset),entry.kind==="image"?"image":"sticky",
          (layout?.x ?? (slot>=0?INBOX.x+(slot%INBOX.columns)*INBOX.width:capture.x+entry.position*270))+(hidden?origin.x:0),
          (layout?.y ?? (slot>=0?Math.floor(slot/INBOX.columns)*INBOX.height:capture.y))+(hidden?origin.y:0),240,
          entry.kind==="image"?Math.max(120,Math.min(480,240/ratio)):entry.kind==="audio"?voiceHeight(asset.transcript):190,{
            ...assetCardModel(asset), height:entry.kind==="image"?Math.max(120,Math.min(480,240/ratio)):entry.kind==="audio"?voiceHeight(asset.transcript):190,
            title:entry.kind==="image"?"Photo":entry.kind==="audio"?"":capture.note_asset?.title||"",
            ...(entry.kind==="text"?{...capture.note_asset?.presentation,noteAsset:true,noteVersion:capture.note_asset?.version??0,editable:!!options.canEdit?.()}:{}),
            parentStack:layout?.parent_stack ?? null, stackRestore:layout?.stack_restore ?? undefined, rotation:layout?.rotation ?? 0, zIndex:layout?.z_index ?? z++,
            captureVersion:layout?.version ?? 0,folderId:folder&&!hidden?`folder:${folder.id}`:null,
            locked:true,
          }));
      }
    }

    for (const node of options.stories()) {
      if (node.kind !== (options.phase() === "development" ? "fragment" : options.phase() === "editing" ? "plot" : "")) continue;
      const folder = stageFolders.find(f => f.id === node.folder_id);
      const hidden = folder?.is_visible === false, origin = folder ? positionOf(folder) : { x: 0, y: 0 };
      const revision = options.revisions().find(r => r.id === node.adopted_revision_id);
      const references = resolveAttachments(revision?.sources || [], {captures:options.captures(),nodes:options.stories(),revisions:options.revisions()});
      const stack=references.length ? `${node.kind}:${node.id}` : null;
      references.forEach((reference,index)=>items.push(base(`reference:${node.id}:${reference.id}`,attachmentCardModel(reference).type,node.x+(hidden?origin.x:0)+stackInset.x(reference),node.y+(hidden?origin.y:0)+stackInset.y(reference),stackWidth(reference),stackHeight(reference),{
        ...attachmentCardModel(reference), height:stackHeight(reference),
        title:reference.kind==="document"?reference.title:"",
        storyReference:true,ownerStoryId:node.id,parentStack:stack,attachmentGroup:`attachments:${node.id}`,rotation:(index%3-1)*3,folderId:folder&&!hidden?`folder:${folder.id}`:null,locked:true,
      })));
      items.push(base(`story:${node.id}`, "note", node.x + (hidden ? origin.x : 0), node.y + (hidden ? origin.y : 0), 240, 180, {
        ...documentCardModel({storyId:node.id,title:node.title,text:revision?.body || "No adopted document",documentKind:node.kind}),
        title: node.title,
        text: revision?.body || "No adopted document", references, parentStack:stack, attachmentGroup:`attachments:${node.id}`, storyId: node.id, storyVersion: node.version,
        folderId: folder && !hidden ? `folder:${folder.id}` : null, locked: true,
      }));
    }

    // A stack waiting for its Fragment sits where the Fragment will be, with a loader on top, until the document arrives.
    if (options.phase() === "development") {
      const nodes = options.stories(), fragments = nodes.filter(n => n.kind === "fragment").length;
      (options.drafting?.() || []).filter(d => !nodes.some(n => n.origin_stack_id === d.stackId)).forEach((d, index) => {
        const slot = fragments + index, x = -750 + (slot % 2) * 320, y = 180 + Math.floor(slot / 2) * 440;
        resolveAttachments(d.sources, { captures: options.captures(), nodes, revisions: options.revisions() }).forEach((reference, i) => items.push(base(`drafting:${d.stackId}:${reference.id}`, attachmentCardModel(reference).type, x + stackInset.x(reference), y + stackInset.y(reference), stackWidth(reference), stackHeight(reference), {
          ...attachmentCardModel(reference), height: stackHeight(reference),
          title: "",
          storyReference: true, drafting: true, ownerStoryId: `drafting:${d.stackId}`, parentStack: `drafting:${d.stackId}`, rotation: (i % 3 - 1) * 3, folderId: null, locked: true,
        })));
      });
    }

    synced.clear();
    for (const item of items) synced.set(item.id, JSON.stringify(item));
    return {
      version: 1, phase: options.phase(), currentCanvas: HOME, items, developmentTable,
      canvases: [{ id: HOME, title: options.projectTitle(), icon: "◈", viewport: { x: 0, y: 0, scale: 1 } }],
    };
  }

  async function saveNow(live: { items: DocItem[] }) {
    const doc={items:live.items.map(i=>structuredClone(i))};
    const notes=doc.items.filter(i=>isNoteAsset(i)&&i.captureId&&(() => {
      const before=synced.get(i.id),old=before?JSON.parse(before):null;
      return !old||!i.noteVersion||["text","title","width","height","color","radiusKind"].some(k=>old[k]!==i[k]);
    })());
    if(notes.length){
      if(!options.saveNotes)throw Error("Note saving is unavailable");
      const saved=await options.saveNotes(notes.map(noteWrite));
      for(const row of saved){
        for(const items of [doc.items,live.items]){
          const item=items.find(i=>i.captureId===row.capture_id&&i.itemKey==="note");
          if(item){item.noteVersion=row.version;if(!item.captureVersion&&row.layout)item.captureVersion=row.layout.version;}
        }
      }
    }
    const pendingMoves: Promise<unknown>[] = [];
    const arrangements: CaptureArrangement[] = [];
    for (const item of doc.items) {
      if (item.storyReference || item.developmentCell) continue;
      if (item.domainFolderId) {
        const before=synced.get(item.id);
        const original=before?JSON.parse(before):null;
        if(original && (original.x!==item.x || original.y!==item.y)) {
          pendingMoves.push(options.moveFolder(item.domainFolderId,item.folderVersion,item.x,item.y).then(version=>{
            item.folderVersion=version;
            const current=live.items.find(i=>i.id===item.id);if(current)current.folderVersion=version;
            const last=synced.get(item.id);
            if(last)synced.set(item.id,JSON.stringify({...JSON.parse(last),folderVersion:version}));
          }));
        }
        continue;
      }
      if (item.storyId) {
        const before = synced.get(item.id), original = before ? JSON.parse(before) : null;
        if (original && (original.x !== item.x || original.y !== item.y || original.folderId !== item.folderId)) {
          const folderId = typeof item.folderId === "string" && item.folderId.startsWith("folder:") ? item.folderId.slice(7) : null;
          pendingMoves.push(options.moveStory(item.storyId, item.storyVersion, folderId, item.x, item.y).then(version => {
            item.storyVersion = version;
            const current=live.items.find(i=>i.id===item.id);if(current)current.storyVersion=version;
            const last = synced.get(item.id);
            if (last) synced.set(item.id, JSON.stringify({ ...JSON.parse(last), storyVersion: version }));
          }));
        }
        continue;
      }
      if (!item.captureId) continue;
      const before = synced.get(item.id);
      const original = before ? JSON.parse(before) : null;
      if (original && ["x","y","folderId","parentStack","stackRestore","rotation","zIndex"].some(key=>JSON.stringify(original[key])!==JSON.stringify(item[key]))) {
        const folderId = typeof item.folderId === "string" && item.folderId.startsWith("folder:") ? item.folderId.slice(7) : null;
        if (options.arrangeItems) arrangements.push({ captureId:item.captureId,itemKey:item.itemKey,version:item.captureVersion,folderId,x:item.x,y:item.y,parentStack:item.parentStack || null,stackRestore:item.stackRestore,rotation:item.rotation || 0,zIndex:item.zIndex || 0 });
        else pendingMoves.push(options.moveItem(item.captureId,item.itemKey,item.captureVersion,folderId,item.x,item.y));
      }
    }
    const changes=doc.items.filter(i=>!i.captureId&&!i.storyId&&!i.domainFolderId&&!i.storyReference&&synced.get(i.id)!==JSON.stringify(i));
    const removed=new Set([...synced.keys()].filter(id=>!id.startsWith("capture:")&&!id.startsWith("folder:")&&!id.startsWith("story:")&&!id.startsWith("reference:")&&!doc.items.some(i=>i.id===id)));
    applying=true;
    try {store.setState(state=>({items:canonicalBoard({schemaVersion:2,items:[
      ...state.items.filter(i=>!removed.has(i.id)&&!changes.some(n=>n.id===i.id)),
      ...changes as SpatialItem[],
    ]}).items}));} finally {applying=false;}
    if (arrangements.length && options.arrangeItems) pendingMoves.push(options.arrangeItems(arrangements).then(layouts => {
      for (const layout of layouts) {
        const item=doc.items.find(i=>i.captureId===layout.capture_id&&i.itemKey===layout.item_key);
        if(item){item.captureVersion=layout.version;const current=live.items.find(i=>i.id===item.id);if(current)current.captureVersion=layout.version;synced.set(item.id,JSON.stringify(item));}
      }
    }));
    await Promise.all(pendingMoves);
    synced.clear();
    for (const item of doc.items) synced.set(item.id, JSON.stringify(item));

  }

  let saveQueue: Promise<unknown> = Promise.resolve();
  const save=(doc:{items:DocItem[]})=>{
    const task=saveQueue.then(()=>saveNow(doc));
    saveQueue=task.catch(()=>{});return task;
  };

  const unsubscribe = store.subscribe(() => {
    if (!applying) listeners.forEach((l) => l());
  });

  const notify = () => listeners.forEach(l => l());
  window.addEventListener("fabula:captures-changed", notify);

  return {
    ephemeral: !!options.ephemeral,
    createFolder: options.createFolder,
    deleteFolder: options.deleteFolder,
    canEdit: () => !!options.canEdit?.(),
    transcribe: options.transcribe,
    saveCaption: options.saveCaption && options.canEdit ? options.saveCaption : undefined,
    documents: options.documents,
    openFolders: options.openFolders,
    canAddCharacter: () => !!options.canAddCharacter?.(),
    addCharacter: options.addCharacter,
    openStory: options.openStory,
    createFragment: options.createFragment,
    createPlot: options.createPlot,
    read,
    save,
    phases: PHASES,
    phase: options.phase,
    projectTitle: options.projectTitle,
    get actions() {
      return options.actions();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      window.removeEventListener("fabula:captures-changed", notify);
      unsubscribe();
      listeners.clear();
    },
    same: (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b),
  };
}

export type Bridge = ReturnType<typeof createBridge>;
