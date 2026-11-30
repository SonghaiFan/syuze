import type { Phase } from "./types";
export interface SpatialItem {
  id: string; type: "sticky" | "note"; x: number; y: number; width: number; height: number;
  text: string; title: string; folderId: string | null; canvasId: string;
  color: string; rotation: number; radiusKind: number; zIndex: number;
  parentStack: string | null; stackRestore?: {x:number;y:number;rotation:number};
}
export interface PersistentBoard { schemaVersion: 2; items: SpatialItem[] }
export interface BoardEnvelope { id: string; version: number; document: PersistentBoard }
export function canonicalBoard(input: PersistentBoard): PersistentBoard {
  if(input.schemaVersion!==2 || !Array.isArray(input.items))throw new Error("Unsupported board format");
  return {schemaVersion:2,items:input.items.map(i=>({
    id:i.id,type:i.type,x:i.x,y:i.y,width:i.width,height:i.height,text:i.text,title:i.title,
    folderId:i.folderId,canvasId:i.canvasId,color:i.color,rotation:i.rotation,radiusKind:i.radiusKind,zIndex:i.zIndex,
    parentStack:i.parentStack,...(i.stackRestore?{stackRestore:i.stackRestore}:{}),
  }))};
}
export function boardFingerprint(input: PersistentBoard) {
 return JSON.stringify(canonicalBoard(input),(_key,value)=>value&&typeof value==="object"&&!Array.isArray(value)
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))):value);
}
export function downloadBoard(document: PersistentBoard) {
 const url=URL.createObjectURL(new Blob([JSON.stringify(canonicalBoard(document),null,2)],{type:"application/json"}));
 const link=window.document.createElement("a");link.href=url;link.download="fabula-board.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
