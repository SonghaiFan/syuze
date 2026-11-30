"use client";

import { useState } from "react";
import type { InterviewFolder } from "@/domain/capture/types";
import { folderThemes, folderThemeMime } from "@/domain/capture/themes";
import type { Phase } from "@/domain/board/types";
import Panel from "./ui/Panel";
import { useT } from "@/lib/i18n/LocaleProvider";

export default function FolderDrawer({ folders, phase, canEdit, onToggle, onCreate, onEmpty, onDelete, onReveal, onClose }: {
  folders: InterviewFolder[]; phase: Phase; canEdit: boolean;
  onToggle: (folder: InterviewFolder, visible: boolean) => Promise<unknown>;
  onCreate: (theme: string) => Promise<unknown>;
  onEmpty: (folder: InterviewFolder) => Promise<unknown>;
  onDelete: (folder: InterviewFolder) => Promise<unknown>;
  onReveal: (id: string) => void; onClose: () => void;
}) {
  const { t } = useT();
  const [pending, setPending] = useState<string[]>([]), [error,setError]=useState("");
  const run=async(key:string,action:()=>Promise<unknown>)=>{
    setPending(ids=>[...ids,key]);setError("");
    try { await action(); } catch { setError("Could not update theme folders. Please retry."); }
    finally { setPending(ids=>ids.filter(id=>id!==key)); }
  };
  return <Panel label={t("Folder drawer")} title={t(phase==="assets"?"Theme library":"Folders")} closeLabel={t("Close folders")} onClose={onClose} autoFocusClose>
    <div className="fb-panel-body">
      {phase==="assets" && <>
        <p className="fb-panel-footer">{t("Drag a theme onto the board. Reuse it to start another thread.")}</p>
        {folderThemes.map(theme=><div key={theme.key} className="fb-row items-start" draggable={canEdit&&!pending.includes(theme.key)} onDragStart={event=>{event.dataTransfer.setData(folderThemeMime,theme.key);event.dataTransfer.effectAllowed="copy";}}>
          <div className="flex-1 py-2"><div>{t(theme.title)}</div><p className="mt-1 text-[var(--fb-text-caption)] text-[var(--fb-ink-muted)]">{t(theme.description)}</p></div>
          <button className="fb-icon-btn" title={t("Add theme")} aria-label={`${t("Add theme")}: ${t(theme.title)}`} disabled={!canEdit||pending.includes(theme.key)} onClick={()=>void run(theme.key,()=>onCreate(theme.key))}>+</button>
        </div>)}
        <h3 className="fb-panel-footer">{t("On the board")}</h3>
      </>}
      {folders.filter(folder => folder.stage === phase).map(folder => <div key={folder.id} className="fb-row">
        {phase!=="assets"&&<input type="checkbox" aria-label={t("Show {title} on board", { title: folder.title })} checked={folder.is_visible !== false} disabled={!canEdit||pending.includes(folder.id)} onChange={e=>void run(folder.id,()=>onToggle(folder,e.target.checked))} />}
        <span className="flex-1">{folder.position+1}. {t(folder.title)}</span>
        <button aria-label={t("Find {title} on board", { title: folder.title })} disabled={folder.is_visible === false} onClick={() => onReveal(`folder:${folder.id}`)} className="fb-row-action">{t("Find")}</button>
        {phase==="assets"&&<button className="fb-row-action" disabled={!canEdit||pending.includes(folder.id)} onClick={()=>void run(folder.id,()=>onEmpty(folder))}>{t("Empty folder")}</button>}
        {phase==="assets"&&<button className="fb-icon-btn" title={t("The assets stay on the board.")} aria-label={`${t("Delete folder")}: ${t(folder.title)}`} disabled={!canEdit||pending.includes(folder.id)} onClick={()=>void run(folder.id,()=>onDelete(folder))}>×</button>}
      </div>)}
      {error&&<p role="alert" className="fb-panel-footer">{t(error)}</p>}
    </div>
  </Panel>;
}
