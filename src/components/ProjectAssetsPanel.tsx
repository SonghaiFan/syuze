"use client";

import { useCaptureBoard } from "@/hooks/useCaptureBoard";
import ProjectSharing from "./ProjectSharing";
import type { ProjectAsset } from "@/hooks/useProjectAssets";
import Panel from "./ui/Panel";
import { useT } from "@/lib/i18n/LocaleProvider";

export default function ProjectAssetsPanel({
  assets, loading, error, onRefresh, onClose,
}: {
  assets: ProjectAsset[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const captured = useCaptureBoard();
  const { t } = useT();
  return (
    <Panel label={t("Library")} title={t("Library")} closeLabel={t("Close library")} onClose={onClose}
      actions={<button onClick={onRefresh} className="fb-row-action !min-h-0 py-1 text-xs">{t("Refresh")}</button>}>
      <div className="fb-panel-body">
        <ProjectSharing />
        {captured.error && <p role="alert" className="px-5 py-3 text-sm">{t(captured.error)}</p>}
        {loading && <p className="px-5 py-6 text-[13px] text-[var(--muted)]">{t("Loading…")}</p>}
        {error && <p role="alert" className="px-5 py-4 text-[13px] text-[var(--danger)]">{t(error)}</p>}
        {!loading && !error && assets.length === 0 && captured.captures.length === 0 && (
          <p className="px-5 py-10 text-center text-[13px] leading-6 text-[var(--muted)]">{t("Nothing saved yet.")}<br />{t("Capture a voice or photo on your phone.")}</p>
        )}
        <ul>
          {captured.captures.filter(c=>c.note.trim()).map(c=><li key={c.id} className="border-t border-[var(--line)] px-5 py-4"><p className="whitespace-pre-wrap text-sm">{c.note}</p></li>)}
          {assets.map((asset) => (
            <li key={asset.id} className="border-t border-[var(--line)] px-5 py-4">
              <div className="flex items-baseline justify-between gap-3 text-xs text-[var(--muted)]">
                <p className="truncate text-[13px] font-medium text-[var(--foreground)]">{asset.title || t(asset.kind === "audio" ? "Voice" : asset.kind === "image" ? "Photo" : "Note")}</p>
                <time className="shrink-0">{new Date(asset.createdAt).toLocaleDateString()}</time>
              </div>
              {asset.kind === "image" && asset.signedUrl && <img src={asset.signedUrl} alt={asset.title || t("Saved photo")} className="mt-3 max-h-56 w-full rounded-lg object-contain" />}
              {asset.kind === "audio" && asset.signedUrl && <audio className="mt-3 h-9 w-full" controls preload="none" src={asset.signedUrl} />}
              {asset.kind === "text" && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-6">{asset.originalText}</p>}
              {asset.kind !== "text" && !asset.signedUrl && <p className="mt-2 text-xs text-[var(--danger)]">{t("File unavailable.")}</p>}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
