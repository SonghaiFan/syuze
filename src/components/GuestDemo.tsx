"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createGuestWorkspace, GUEST_PROJECT, type GuestWorkspace } from "@/domain/demo/guest";
import { SpatialBoardView, type SpatialBoardHandle } from "./SpatialBoard";
import { useWhiteboardStore } from "@/lib/store";
import type { Phase } from "@/domain/board/types";
import { useT } from "@/lib/i18n/LocaleProvider";
import { NoticeProvider } from "./ui/Notice";
export default function GuestDemo({mode}:{mode:"start"|"example"}){
 const {t}=useT();
 const [model,setModel]=useState<GuestWorkspace>();const [error,setError]=useState("");
 useEffect(()=>{let active=true;useWhiteboardStore.setState({items:[]});sessionStorage.removeItem('fabula-folder-view:小蓝船 · 访客体验');void createGuestWorkspace(mode).then(m=>{if(active)setModel(m);}).catch(()=>setError("The demo could not be opened right now. Please refresh and retry."));return()=>{active=false;};},[mode]);
 return model?<GuestBoard model={model} mode={mode}/>:<main className="p-10">{t(error||"Opening the demo…")}</main>;
}
const stages:Phase[]=["assets","development","editing"];
function GuestBoard({model,mode}:{model:GuestWorkspace;mode:"start"|"example"}){
 const {t}=useT();
 const state=useSyncExternalStore(model.subscribe,model.snapshot,model.snapshot);
 const [stage,setStage]=useState<Phase>(mode==="example"?"development":"assets");
 const completed=useRef(new Set<Phase>(mode==="example"?["assets"]:[]));
 const introduced=useRef(new Set<Phase>(mode==="example"?["assets"]:[]));
 const [activity,setActivity]=useState<"intro"|"exit">("intro");
 const board=useRef<SpatialBoardHandle>(null),lock=useRef(false),alive=useRef(true);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(""),[error,setError]=useState("");
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const planFor=async(stage:Phase)=>stage==="assets"?await model.assetPlan():stage==="development"?model.developmentPlan():model.editingPlan();
 const introduce=async(stage:Phase)=>{
  if(introduced.current.has(stage))return;
  introduced.current.add(stage);setActivity("intro");setBusy(true);setProgress("");
  try{await board.current!.waitForPhase(stage);if(stage==="development"){setProgress(t("Writing Fragments…"));await model.untilFragments();}const plan=await planFor(stage);await board.current!.organize(plan.slice(0,1),setProgress,true);}
  catch(e){introduced.current.delete(stage);throw e;}
 };
 useEffect(()=>{
  if(introduced.current.has(stage))return;
  const timer=setTimeout(()=>{
   if(lock.current)return;lock.current=true;
   void introduce(stage).catch(e=>{if(alive.current)setError(e instanceof Error?e.message:"Demo failed");}).finally(()=>{lock.current=false;if(alive.current)setBusy(false);});
  },0);
  return()=>clearTimeout(timer);
 },[stage]); // Entry demonstrations run once, independent of board updates.
 const organize=async(stage:Phase)=>{
  setActivity("exit");
  if(stage==="development")await model.untilFragments();
  const plan=await planFor(stage);
  await board.current!.organize(plan.filter(model.needsOrganization),setProgress,false);
  if(!alive.current)return;
  if(plan.some(model.needsOrganization))throw Error("Arranging failed, please retry");
  if(stage==="development")await model.preparePlots();
 };
 const changeStage=async(target:Phase|"memoir")=>{
  if(lock.current)return;
  const board_=board.current!,destination:Phase=target==="memoir"?"editing":target;
  if(target==="memoir"){if(board_.memoirOpen())return;}
  else{if(!(await board_.closeMemoir())&&destination===stage)return;}
  lock.current=true;setError("");
  try{
   await board_.prepareNavigation();
   const start=stages.indexOf(stage),end=stages.indexOf(destination);
   for(let i=start;i<end;i++){
    const from=stages[i];
    if(completed.current.has(from))continue;
    setBusy(true);setProgress("");setStage(from);await board_.waitForPhase(from);
    await introduce(from);await organize(from);if(!alive.current)return;
    completed.current.add(from);
   }
   if(alive.current){
    setStage(destination);await board_.waitForPhase(destination);await introduce(destination);
    // Editing is the last board stage: arrive, demonstrate one move, then arrange the rest so chapters can follow its columns.
    if(destination==="editing"&&!completed.current.has("editing")){setBusy(true);setProgress("");await organize("editing");completed.current.add("editing");}
    if(target==="memoir"&&alive.current)await board_.openMemoir();
   }
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:"Arranging failed, please retry");}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 const guidance={assets:"Group related notes, photos and recordings, then place them in a folder.",development:"Place each Fragment in the grid by character and time.",editing:"Arrange Plots in reading order, then choose Memoir to open your book."};
 const cover={eyebrow:t("FAMILY MEMOIR"),subtitle:"陈远舟的家庭回忆录",note:t("Open the book and turn the pages to read the story")};
 const actions={qr:()=>{},feed:()=>{},library:()=>{},exportBackup:()=>{},signOut:()=>{location.href="/";},setPhase:(p:Phase)=>{void changeStage(p);}};
 const captureBoard={createFolder:model.createFolder,deleteFolder:model.deleteFolder,saveNotes:model.saveNotes,retryNotes:async()=>[],noteError:"",folders:state.folders,captures:state.captures,error:"",canEdit:true,refresh:model.refresh,transcribe:model.transcribe,saveCaption:model.saveCaption,arrangeItems:model.arrangeItems,moveItem:model.moveItem,updateFolder:model.updateFolder,retryArrangement:async()=>[],dismissArrangement:()=>{}};
 const story={projectId:GUEST_PROJECT,loaded:true,nodes:state.nodes,revisions:state.revisions,error:"",pending:false,write:model.write,move:model.move,refresh:model.refresh,dismiss:()=>{},draftKey:"guest-ephemeral"};
 return <NoticeProvider><div className={busy?"demo-transitioning":""} aria-busy={busy} inert={busy || undefined}><SpatialBoardView ref={board} onStage={t=>void changeStage(t)} navDisabled={busy} cover={cover} actions={actions} phase={stage} projectTitle="小蓝船 · 访客体验" captureBoard={captureBoard} story={story} ensureStack={model.ensureStack} addCharacter={model.addCharacter} ephemeral/></div>
 {busy&&<div className="floating demo-transition-status" role="status"><strong>{t(activity==="intro"?"Watch how to organize your first group":"Putting the remaining memories in place")}</strong><span>{t(guidance[stage])}</span><small>{progress}</small></div>}
 {error&&<p className="floating demo-transition-status" role="alert">{t(error)}</p>}
 </NoticeProvider>;
}
