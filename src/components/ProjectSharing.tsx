"use client";

import { useEffect, useState } from "react";
import { useActiveProjectSession } from "./ProjectGate";
import { useT } from "@/lib/i18n/LocaleProvider";

export default function ProjectSharing() {
  const { client, user, projectId, selectProject } = useActiveProjectSession();
  const { t } = useT();
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [owner, setOwner] = useState(false);
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void client.from("projects").select("id,title").eq("status", "active").then(({ data }) => { if (active) setProjects(data || []); });
    void client.from("project_members").select("role").eq("project_id", projectId).eq("user_id", user.id).is("revoked_at", null).single()
      .then(({ data }) => { if (active) setOwner(data?.role === "owner"); });
    return () => { active = false; };
  }, [client, projectId, user.id]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await action(); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update project"); }
    finally { setBusy(false); }
  }
  return <details className="border-t border-[var(--line)] px-5 py-3 text-[13px]">
    <summary className="cursor-pointer list-none text-[var(--muted)] transition-colors hover:text-[var(--foreground)]">{t("Project & sharing")}</summary>
    <div className="space-y-3 pb-2 pt-4">
      <select aria-label={t("Current project")} disabled={busy} value={projectId} onChange={(e) => void run(() => selectProject(e.target.value))} className="input !py-2">
        {projects.map((p) => <option key={p.id} value={p.id}>{t(p.title)}</option>)}
      </select>
      {owner && <button disabled={busy} onClick={() => void run(async () => {
        const result = await client.rpc("create_project_invite", { target_project: projectId, invite_role: "contributor" });
        if (result.error) throw new Error(result.error.message);
        setInvite(result.data);
      })} className="btn btn-outline w-full">{t("Create invitation")}</button>}
      {invite && <div><p className="text-xs text-[var(--muted)]">{t("One person can join within 7 days.")}</p><textarea aria-label={t("Invitation code")} readOnly value={invite} className="input mt-1.5 text-xs" /></div>}
      <div className="flex gap-2">
        <input aria-label={t("Invitation to redeem")} placeholder={t("Invitation code")} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className="input !py-2" />
        <button disabled={busy || !code.trim()} onClick={() => void run(async () => {
          const result = await client.rpc("redeem_project_invite", { invite_token: code.trim() });
          if (result.error) throw new Error(result.error.message);
          await selectProject(result.data[0].id);
          setCode("");
        })} className="btn btn-outline">{t("Join")}</button>
      </div>
      {message && <p role="alert" className="text-[var(--danger)]">{t(message)}</p>}
    </div>
  </details>;
}
