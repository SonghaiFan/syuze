import assert from "node:assert/strict";
import { TranscriptionError, transcribeOriginal } from "./lib/openrouter-transcription.mjs";
import { processTranscriptionJob, claimAndTranscribe } from "./lib/transcription-worker.mjs";
const bytes = Buffer.from("synthetic audio fixture");
const options = { apiKey: "synthetic-test-key" };
let request;
const result = await transcribeOriginal(bytes, "audio/webm;codecs=opus", { ...options, fetchImpl: async (url, init) => {
  request = { url, body: JSON.parse(init.body) };
  return Response.json({ text: " A synthetic memory. ", usage: { seconds: 2, cost: 0.01, private_metadata: "excluded" } });
} });
assert.equal(result.text, "A synthetic memory.");
assert.equal(request.body.input_audio.format, "webm");
assert.equal(Buffer.from(request.body.input_audio.data, "base64").toString(), bytes.toString());
assert.deepEqual(result.usage, { cost: 0.01, seconds: 2 });
for (const [status, retryable] of [[401, false], [402, false], [403, false], [400, false], [413, false], [429, true], [502, true]]) {
  await assert.rejects(transcribeOriginal(bytes, "audio/wav", { ...options, fetchImpl: async () => new Response("sensitive provider body", { status, headers: { "Retry-After": "45" } }) }), (error) => error.code === `OPENROUTER_HTTP_${status}` && error.retryable === retryable && error.retrySeconds === 45 && !error.message.includes("sensitive"));
}
await assert.rejects(transcribeOriginal(bytes, "audio/wav", { ...options, fetchImpl: async () => { throw new Error("sensitive network metadata"); } }), (e) => e.code === "PROVIDER_NETWORK" && e.retryable);
await assert.rejects(transcribeOriginal(bytes, "audio/wav", { ...options, fetchImpl: async () => Response.json({ text: "" }) }), (e) => e.code === "NO_SPEECH_DETECTED" && !e.retryable);
const calls = [];
const client = { storage: { from: () => ({ download: async () => ({ data: new Blob([bytes]), error: null }) }) }, rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } };
const job = { id: "synthetic-job", token: "synthetic-lease", model: "synthetic-model", input: { bucket: "private", object_key: "immutable-original", byte_size: bytes.length, mime_type: "audio/wav" } };
await processTranscriptionJob(client, job, { transcribe: async () => ({ text: "Saved result", usage: {}, durationMs: 10 }) });
assert.equal(calls.at(-1).name, "finish_transcription_job");
assert.equal(calls.at(-1).args.token, job.token);
await processTranscriptionJob(client, job, { transcribe: async () => { throw new TranscriptionError("OPENROUTER_HTTP_429", true, 45); } });
assert.equal(calls.at(-1).name, "fail_transcription_job");
assert.equal(calls.at(-1).args.retryable, true);
assert.equal(calls.at(-1).args.retry_seconds, 45);
const controller = new AbortController(); controller.abort(); const count = calls.length;
await processTranscriptionJob(client, job, { signal: controller.signal, transcribe: async () => { throw new Error("must not call provider"); } });
assert.equal(calls.length, count);
console.log("PASS: OpenRouter request format, retry/error classification, redaction, original download, lease completion and shutdown fencing.");

const pausedCalls = [];
assert.equal(await claimAndTranscribe({ rpc: async () => { pausedCalls.push("claim"); throw Error("Must stay local"); } }), false);
await processTranscriptionJob({ rpc: async () => { pausedCalls.push("direct"); } }, job);
assert.deepEqual(pausedCalls, [], "Demo mode must never claim or send recordings to the provider");
console.log("PASS: demo mode pauses external transcription, including direct worker entry.");
