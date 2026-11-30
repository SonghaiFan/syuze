export const DEFAULT_TRANSCRIPTION_MODEL = "openai/whisper-large-v3-turbo";
const formats = { "audio/mp4": "mp4", "audio/x-m4a": "m4a", "audio/m4a": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/aac": "aac", "audio/flac": "flac" };
export class TranscriptionError extends Error {
  constructor(code, retryable = false, retrySeconds = 0) { super(code); this.code = code; this.retryable = retryable; this.retrySeconds = retrySeconds; }
}
export async function transcribeOriginal(bytes, mimeType, { apiKey = process.env.OPENROUTER_API_KEY, model = process.env.OPENROUTER_TRANSCRIBE_MODEL || DEFAULT_TRANSCRIPTION_MODEL, signal, fetchImpl = fetch } = {}) {
  if (!apiKey?.trim()) throw new TranscriptionError("OPENROUTER_KEY_MISSING");
  const format = formats[mimeType.split(";", 1)[0].trim().toLowerCase()];
  if (!format) throw new TranscriptionError("UNSUPPORTED_AUDIO_FORMAT");
  const started = Date.now();
  let response;
  try {
    response = await fetchImpl("https://openrouter.ai/api/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input_audio: { data: Buffer.from(bytes).toString("base64"), format }, response_format: "json", temperature: 0 }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    });
  } catch (error) { throw new TranscriptionError(error?.name === "TimeoutError" ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK", true); }
  if (!response.ok) {
    const retryable = [408, 425, 429].includes(response.status) || response.status >= 500;
    const retryAfter = response.headers.get("retry-after");
    const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : retryAfter ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000) : 0;
    throw new TranscriptionError(`OPENROUTER_HTTP_${response.status}`, retryable, Number.isFinite(seconds) ? Math.max(0, Math.min(3600, seconds)) : 0);
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data.text !== "string") throw new TranscriptionError("INVALID_PROVIDER_RESPONSE", true);
  if (!data.text.trim()) throw new TranscriptionError("NO_SPEECH_DETECTED");
  if (data.text.length > 200_000) throw new TranscriptionError("TRANSCRIPT_TOO_LARGE");
  const usage = {};
  for (const field of ["cost", "input_tokens", "output_tokens", "seconds", "total_tokens"]) {
    if (typeof data.usage?.[field] === "number" && Number.isFinite(data.usage[field])) usage[field] = data.usage[field];
  }
  return { text: data.text.trim(), usage, durationMs: Date.now() - started };
}
