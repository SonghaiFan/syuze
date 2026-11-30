"use client";

import { useEffect, useRef, useState } from "react";
import { useCaptureInterview } from "@/hooks/useCaptureInterview";
import MobileView from "./MobileView";
import { useT } from "@/lib/i18n/LocaleProvider";

function Attachment({ blob, kind, name }: { blob: Blob; kind: string; name: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return kind === "image"
    ? <img src={url || undefined} alt={name} className="h-24 w-24 rounded-lg object-cover" />
    : <audio aria-label={name} controls src={url || undefined} className="h-12 w-full" />;
}

export default function CaptureInterview() {
  const flow = useCaptureInterview();
  const { t, locale } = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const index = flow.folders.findIndex(folder => folder.id === flow.folderId);
  const hasContent = !!flow.draft && (!!flow.draft.note.trim() || flow.draft.media.length > 0);
  const disabled = flow.busy || flow.recording || !flow.prompt;
  const routineMessage = /^(Attachment saved|Asset saved|Submitted assets synced|Draft discarded)/.test(flow.message);

  return <MobileView
    isConnected={!!flow.prompt}
    projectTitle={flow.projectTitle}
    onSignOut={flow.onSignOut}
    activeCardName={flow.folders[index]?.title}
    activeCardStepInfo={index >= 0 ? t("{n} of {total}", { n: index + 1, total: flow.folders.length }) : undefined}
    isRecording={flow.recording}
    isUploading={flow.busy}
    pendingUploadCount={flow.pending}
    isRecordingSupported={flow.supported}
    recordingBlockedReason="To record, open the secure phone link and allow microphone access."
    feedback=""
    guidedQuestion={flow.prompt?.question || "Preparing your question…"}
    isQuestionLoading={!flow.prompt}
    lastAction={flow.message === "Submitted assets synced" ? "Memory sent to your whiteboard" : flow.message && !routineMessage ? flow.message : null}
    fileInputRef={fileInputRef}
    canCapture={!!flow.prompt}
    captureStatus={flow.recording ? "Listening. Tap to finish." : flow.busy || !flow.localSaved ? "Saving…" : flow.draft ? "Saved on this phone" : undefined}
    noteEditor={{ value: flow.draft?.note || "", onChange: flow.setNote }}
    onSaveTextNote={async () => { await flow.save(); return false; }}
    onLoadGuidedQuestion={flow.retryQuestion}
    onToggleRecording={() => void flow.toggleRecording()}
    onPhotoInputChange={async event => {
      const input = event.currentTarget;
      const files = Array.from(input.files || []);
      try { await flow.addPhotos(files); }
      catch (error) { window.alert(t((error as Error).message)); }
      finally { input.value = ""; }
    }}
    onRetryPendingUploads={() => void flow.retry()}
    questionAction={flow.prompt ? <button className="mt-5 min-h-11 self-start text-lg text-[var(--muted)]" onClick={() => {
      window.speechSynthesis?.cancel();
      window.speechSynthesis?.speak(Object.assign(new SpeechSynthesisUtterance(t(flow.prompt!.question)), { lang: locale === "zh" ? "zh-CN" : "en-US" }));
    }}>{t("Listen to question")}</button> : <button className="mt-5 min-h-11 self-start text-lg" onClick={flow.retryQuestion}>{t("Try again")}</button>}
    collectedContent={flow.draft && <section className="mt-5" aria-label={t("Collected memories")}>
      <div className="flex flex-wrap gap-3">{flow.draft.media.map(media => <Attachment key={media.id} blob={media.blob} kind={media.kind} name={media.fileName} />)}</div>
      {hasContent && <button className="mt-3 min-h-11 text-lg underline underline-offset-4" disabled={disabled || !flow.localSaved} onClick={() => void flow.save()}>{t("Save this memory")}</button>}
      {!hasContent && <button className="min-h-11 text-lg text-[var(--muted)]" disabled={disabled} onClick={() => void flow.discard()}>{t("Clear empty note")}</button>}
    </section>}
    footerNavigation={<nav className="mt-4 flex items-center justify-between text-lg" aria-label={t("Interview steps")}>
      <button className="min-h-11 disabled:opacity-40" disabled={disabled || !!flow.draft || index <= 0} onClick={() => void flow.step(-1)}>{t("Previous")}</button>
      <button className="min-h-11 disabled:opacity-40" disabled={disabled || !flow.localSaved || index < 0 || (!!flow.draft && !hasContent) || (index === flow.folders.length - 1 && !hasContent)} onClick={async () => {
        if (flow.draft) await flow.save();
        await flow.step(1);
      }}>{t(hasContent ? (index === flow.folders.length - 1 ? "Finish" : "Save & next") : "Next")}</button>
    </nav>}
  />;
}
