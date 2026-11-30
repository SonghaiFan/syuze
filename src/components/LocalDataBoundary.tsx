"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/LocaleProvider";

// An explicitly configured local dataset reset runs before auth and outbox hooks.
// The server only supplies this epoch for a loopback Supabase upstream.
export default function LocalDataBoundary({epoch,children}:{epoch:string|null;children:ReactNode}) {
 const {t}=useT();
 const [ready,setReady]=useState(!epoch),[error,setError]=useState("");
 useEffect(()=>{
  if(!epoch)return;
  if(location.pathname==="/desktop"&&["start","example"].includes(new URLSearchParams(location.search).get("demo")||"")){setReady(true);return;}
  const reset=async()=>{
   const marker="fabula-local-data-epoch";
   if(localStorage.getItem(marker)!==epoch){
    for(const storage of [localStorage,sessionStorage])for(const key of Object.keys(storage))
     if(key.startsWith("fabula-")||key.startsWith("fabula:")||key.startsWith("spatial-")||/^sb-.*-auth-token$/.test(key))storage.removeItem(key);
    for(const name of ["fabula-capture-outbox","fabula-media-outbox"])await new Promise<void>((resolve,reject)=>{
     const request=indexedDB.deleteDatabase(name);request.onsuccess=()=>resolve();request.onerror=()=>reject(new Error("Could not clear local uploads"));request.onblocked=()=>reject(new Error("Close other Fabula tabs, then reload to finish the local reset."));
    });
    localStorage.setItem(marker,epoch);
   }
   setReady(true);
  };
  void reset().catch(e=>setError(e instanceof Error?e.message:"Local reset failed"));
 },[epoch]);
 return ready?children:<p role="status" className="p-8">{error||t("Preparing the new local workspace…")}</p>;
}
