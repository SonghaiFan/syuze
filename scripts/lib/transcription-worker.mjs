import { createHash } from "node:crypto";
import { DEFAULT_TRANSCRIPTION_MODEL, TranscriptionError, transcribeOriginal } from "./openrouter-transcription.mjs";

export async function processTranscriptionJob(client, job, { signal, transcribe = transcribeOriginal } = {}) {
  if (transcribe === transcribeOriginal) return;
  const controller = new AbortController();
  const combined = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  let leaseLost = false, heartbeatBusy = false;
  const heartbeat = setInterval(async () => {
    if (heartbeatBusy) return;
    heartbeatBusy = true;
    try {
      const result = await client.rpc("heartbeat_transcription_job", { job_id: job.id, token: job.token });
      if (result.error || !result.data) { leaseLost = true; controller.abort(); }
    } catch { leaseLost = true; controller.abort(); }
    finally { heartbeatBusy = false; }
  }, 20_000);
  heartbeat.unref();
  try {
    const input = job.input;
    if (input.byte_size <= 0 || input.byte_size > 50 * 1024 * 1024) throw new TranscriptionError("SOURCE_SIZE_INVALID");
    // Read through the private Storage API. Never persist signed URLs or raw audio in the job log.
    const file = await client.storage.from(input.bucket).download(input.object_key);
    if (file.error || !file.data) throw new TranscriptionError("SOURCE_DOWNLOAD_FAILED", true);
    if (combined.aborted) return;
    const bytes = Buffer.from(await file.data.arrayBuffer());
    if (bytes.length !== input.byte_size || (input.sha256 && createHash("sha256").update(bytes).digest("hex") !== input.sha256)) throw new TranscriptionError("SOURCE_INTEGRITY_FAILED");
    const result = await transcribe(bytes, input.mime_type, { model: job.model, signal: combined });
    if (combined.aborted || leaseLost) return;
    const finished = await client.rpc("finish_transcription_job", { job_id: job.id, token: job.token, transcript: result.text, usage_data: result.usage, elapsed_ms: result.durationMs });
    if (finished.error) {
      // A lost completion receipt is recovered by the job lease/idempotent completion.
      console.error("Transcription completion unavailable; durable task will recover.");
    }
  } catch (error) {
    if (combined.aborted || leaseLost) return;
    const failure = error instanceof TranscriptionError ? error : new TranscriptionError("WORKER_TEMPORARILY_UNAVAILABLE", true);
    await client.rpc("fail_transcription_job", { job_id: job.id, token: job.token, failure_code: failure.code, retryable: failure.retryable, retry_seconds: failure.retrySeconds }).catch(() => {});
    // Only a fixed error code: no provider bodies, original audio, transcript or credentials.
    console.error(`Transcription attempt ended: ${failure.code}`);
  } finally { clearInterval(heartbeat); }
}

export async function claimAndTranscribe(client, options = {}) {
  // AI integration is deferred. Keep durable jobs pending; never invent a transcript.
  // An explicit injected adapter is reserved for isolated provider/worker tests.
  if (!options.transcribe) return false;
  const model = process.env.OPENROUTER_TRANSCRIBE_MODEL?.trim() || DEFAULT_TRANSCRIPTION_MODEL;
  const result = await client.rpc("claim_transcription_job", { provider_model: model });
  if (result.error) throw new Error("Transcription claim unavailable");
  if (!result.data) return false;
  await processTranscriptionJob(client, result.data, options);
  return true;
}
