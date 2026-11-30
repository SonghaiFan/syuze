"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSocket } from "@/lib/socket";
import { useWhiteboardStore } from "@/lib/store";
import type { Phase } from "@/domain/board/types";
import SpatialBoard from "./SpatialBoard";
import type { SpatialBoardHandle } from "./SpatialBoard";
import { useWhiteboardSocket } from "@/hooks/useWhiteboardSocket";
import { useSocketSession } from "@/hooks/useSocketSession";
import { downloadBoard } from "@/domain/board/persistence";
import { useActiveProjectSession } from "./ProjectGate";
import { useProjectAssets } from "@/hooks/useProjectAssets";
import ProjectAssetsPanel from "./ProjectAssetsPanel";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/lib/i18n/LocaleProvider";

function Whiteboard() {
 const {t}=useT(),session=useActiveProjectSession(),assets=useProjectAssets(),ref=useRef<SpatialBoardHandle>(null);
 const [phase,setPhase]=useState<Phase>(()=>{ const saved=localStorage.getItem(`fabula-stage:${session.projectId}:${session.user.id}`); return saved === "development" || saved === "editing" ? saved : "assets"; }),[qr,setQR]=useState(false),[library,setLibrary]=useState(false);
 useEffect(()=>{localStorage.setItem(`fabula-stage:${session.projectId}:${session.user.id}`,phase);},[phase,session.projectId,session.user.id]);
 const sessionId=useSocketSession("desktop"),{socket}=useSocket(sessionId);
 const setConnected=useWhiteboardStore(s=>s.setConnected);
 const {mobileUrl}=useWhiteboardSocket({socket,sessionId,setConnected});
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key.toLowerCase()==="q"&&!(e.target as HTMLElement)?.closest('input,textarea,[contenteditable="true"]'))setQR(v=>!v);};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[]);
 const actions=useMemo(()=>({qr:()=>setQR(true),feed:()=>setLibrary(true),library:()=>setLibrary(true),
  exportBackup:()=>downloadBoard({schemaVersion:2,items:useWhiteboardStore.getState().items}),
  signOut:()=>void session.onSignOut(),setPhase,
 }),[session]);
 return <>
  <SpatialBoard ref={ref} actions={actions} phase={phase} projectTitle={session.projectTitle} />
  {library&&<ProjectAssetsPanel assets={assets.assets} loading={assets.loading} error={assets.error} onRefresh={assets.refresh} onClose={()=>setLibrary(false)} />}
  {qr&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 p-6 backdrop-blur-sm" onClick={()=>setQR(false)}>
   <div className="text-center" onClick={e=>e.stopPropagation()}><QRCodeSVG value={mobileUrl} size={176} level="M" className="mx-auto" />
    <h2 className="mt-6 text-2xl">{t("Scan with your phone.")}</h2><p className="mt-3 max-w-sm break-all text-xs">{mobileUrl}</p><button className="btn mt-6" onClick={()=>setQR(false)}>{t("Done")}</button>
   </div>
  </div>}
 </>;
}
export default dynamic(()=>Promise.resolve(Whiteboard),{ssr:false});
