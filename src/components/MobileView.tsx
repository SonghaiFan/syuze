"use client";

import { BrandMark } from "./ui/Brand";
import type React from "react";
import { useState } from "react";
import ProjectSharing from "./ProjectSharing";
import { useT } from "@/lib/i18n/LocaleProvider";
import LanguageToggle from "@/lib/i18n/LanguageToggle";

interface MobileViewProps {
  questionAction?: React.ReactNode;
  collectedContent?: React.ReactNode;
  footerNavigation?: React.ReactNode;
  noteEditor?: { value: string; onChange: (value: string) => void };
  captureStatus?: string;
  canCapture?: boolean;
  isConnected: boolean;
  projectTitle: string;
  onSignOut: () => Promise<void>;
  activeCardName?: string;
  activeCardImage?: string;
  activeCardStepInfo?: string;

  isRecording: boolean;
  isUploading: boolean;
  pendingUploadCount: number;
  isRecordingSupported: boolean;
  recordingBlockedReason: string | null;
  feedback: string;
  guidedQuestion: string;
  isQuestionLoading: boolean;
  lastAction: string | null;

  fileInputRef: React.RefObject<HTMLInputElement | null>;

  onSaveTextNote: (text: string) => Promise<boolean>;
  onLoadGuidedQuestion: () => void;
  onToggleRecording: () => void;
  onPhotoInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRetryPendingUploads: () => void;
}

export default function MobileView({
  questionAction,
  collectedContent,
  footerNavigation,
  noteEditor,
  captureStatus,
  canCapture = true,
  isConnected,
  projectTitle,
  onSignOut,
  activeCardName,
  activeCardImage,
  activeCardStepInfo,
  isRecording,
  isUploading,
  pendingUploadCount,
  isRecordingSupported,
  recordingBlockedReason,
  feedback,
  guidedQuestion,
  isQuestionLoading,
  lastAction,
  fileInputRef,
  onSaveTextNote,
  onLoadGuidedQuestion,
  onToggleRecording,
  onPhotoInputChange,
  onRetryPendingUploads,
}: MobileViewProps) {
  const { t } = useT();
  const [note, setNote] = useState("");
  const busy = isUploading;
  const status = t(captureStatus || (isUploading
    ? "Saving…"
    : isRecording
        ? "Listening. Tap to finish."
        : isRecordingSupported
          ? "Tap to speak"
          : "Recording unavailable"));

  return (
    <div className="app-canvas grid h-[100dvh] grid-rows-[auto_minmax(0,1fr)] overflow-hidden text-[var(--foreground)]">
      <header className="px-6 pt-5">
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <div className="flex min-w-0 items-center gap-2 text-base">
            <BrandMark className="capture-brand-mark" />
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isConnected ? "bg-[var(--success)]" : "bg-[var(--line-strong)]"}`} aria-hidden="true" />
            <span className="truncate text-[var(--muted)]">{t(projectTitle)}{isConnected && activeCardName ? ` · ${activeCardName}` : ""}</span>
          </div>
          <div className="flex items-center gap-5 text-base text-[var(--muted)]">
            <LanguageToggle className="min-h-11 transition-colors hover:text-[var(--foreground)]" />
            <button onClick={() => void onSignOut()} disabled={isUploading || isRecording} className="min-h-11 transition-colors hover:text-[var(--foreground)]">{t("Sign out")}</button>
          </div>
        </div>
      </header>

      <main className="col-start-1 row-start-2 min-h-0 overflow-y-auto px-6">
        <div className="mx-auto flex min-h-full w-full max-w-md flex-col pt-8 pb-64">
          {activeCardName && (
            <div className="animate-fade mb-6 flex items-center gap-3">
              {activeCardImage && <img src={activeCardImage} alt="" className="h-10 w-10 rounded-lg object-cover ring-1 ring-[var(--line)]" />}
              <div className="min-w-0">
                <p className="truncate text-xl font-medium">{activeCardName}</p>
                {activeCardStepInfo && <p className="truncate text-base text-[var(--muted)]">{activeCardStepInfo}</p>}
              </div>
            </div>
          )}

          <h1 key={guidedQuestion} className="font-serif-display animate-rise text-[2.15rem] leading-[1.25]">
            {t(guidedQuestion || "Connecting…")}
          </h1>
          {questionAction ?? <button onClick={onLoadGuidedQuestion} disabled={isQuestionLoading} className="mt-5 self-start text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--foreground)] disabled:opacity-50">
            {isQuestionLoading ? t("Finding another…") : t("Ask something else")}
          </button>}

          {collectedContent}
          {lastAction && <p className="animate-pop mt-6 text-lg text-[var(--success)]">{t(lastAction)}</p>}
          {pendingUploadCount > 0 && (
            <p className="mt-6 text-lg text-[var(--muted)]">
              {t("{n} waiting to sync.", { n: pendingUploadCount })}{" "}
              <button onClick={onRetryPendingUploads} disabled={isUploading} className="text-[var(--foreground)] underline underline-offset-4 disabled:opacity-50">
                {isUploading ? t("Saving…") : t("Retry")}
              </button>
            </p>
          )}

          <details className="mt-8 border-t border-[var(--line)] pt-4 text-lg">
            <summary className="cursor-pointer list-none text-[var(--muted)] transition-colors hover:text-[var(--foreground)]">{noteEditor ? t("Add a note") : t("Write instead")}</summary>
            <textarea aria-label={t("Written memory")} placeholder={t("Write a memory…")} value={noteEditor?.value ?? note} onChange={(e) => noteEditor ? noteEditor.onChange(e.target.value) : setNote(e.target.value)} maxLength={200000} rows={4} className="input mt-3 resize-none !text-xl" disabled={busy || isRecording || !canCapture} />
            <button disabled={isUploading || isRecording || !(noteEditor?.value ?? note).trim()} onClick={async () => { if (await onSaveTextNote(noteEditor?.value ?? note)) setNote(""); }} className="btn btn-primary mt-3 min-h-12 !text-lg">{t("Save")}</button>
          </details>
          <div className="mt-2 -mx-5"><ProjectSharing /></div>
        </div>
      </main>

      <footer className="pointer-events-none z-10 col-start-1 row-start-2 self-end bg-transparent px-6 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 [&_button]:pointer-events-auto">
        <div className="mx-auto w-full max-w-md">
          {!isRecordingSupported && recordingBlockedReason && (
            <p className="mb-3 text-center text-base text-[var(--signal)]">{t(recordingBlockedReason)}</p>
          )}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center">
            <span />
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleRecording}
                disabled={busy || !isRecordingSupported || !canCapture}
                aria-label={isRecording ? t("Stop recording") : t("Record voice")}
                className={`relative flex h-20 w-20 items-center justify-center rounded-full transition-all duration-300 active:scale-95 disabled:opacity-40 ${
                  isRecording ? "recording-ring bg-[var(--signal)]" : "bg-[var(--foreground)]"
                }`}
              >
                {isRecording ? (
                  <span className="h-8 w-8 rounded-[5px] bg-white" />
                ) : (
                  <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--background)" strokeWidth="1.6" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
                )}
              </button>
              <span className="text-base font-medium">{isRecording ? t("Finish recording") : t("Record voice")}</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={busy || isRecording || !canCapture}
                aria-label={t("Add photo")}
                className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--line-strong)] transition-colors hover:bg-[var(--accent-soft)] disabled:opacity-40"
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.2-2h6.6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.2" /></svg>
              </button>
              <span className="text-sm text-[var(--muted)]">{t("Photo")}</span>
            </div>
          </div>
          <p role="status" className="mt-1 text-center text-sm text-[var(--muted)]">{status}</p>
          {footerNavigation}
        </div>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={busy || isRecording || !canCapture}
        className="hidden"
        onChange={onPhotoInputChange}
      />

      {feedback && (
        <div className="animate-pop pointer-events-none fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-full bg-[var(--foreground)] px-5 py-2.5 text-[13px] text-[var(--background)]">
          {t(feedback)}
        </div>
      )}
    </div>
  );
}
