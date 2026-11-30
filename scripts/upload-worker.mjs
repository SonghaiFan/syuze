import { createClient } from "@supabase/supabase-js";

import { claimAndTranscribe } from "./lib/transcription-worker.mjs";
import { existsSync } from "node:fs";
// Node 22 loads server settings without exposing them to browser bundles or logs.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const shutdown = new AbortController();
const url = process.env.SUPABASE_UPSTREAM_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Worker requires server-only Supabase URL and service role key");
const client = createClient(url, key, { global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) }) }, auth: { persistSession: false, autoRefreshToken: false } });
let stopped = false;
let wake;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stopped = true; shutdown.abort(); wake?.(); });
while (!stopped) {
  try {
    const claimed = await client.rpc("claim_upload_job");
    if (claimed.error) throw new Error("Claim failed");
    const job = claimed.data?.[0];
    if (job) {
      const finished = await client.rpc("finish_upload_job", { job_id: job.id, token: job.lease_token });
      if (finished.error) throw new Error("Completion failed; lease will recover");
      continue;
    }
    if (await claimAndTranscribe(client, { signal: shutdown.signal })) continue;
    const cleaned = await client.rpc("cleanup_upload_jobs");
    if (cleaned.error) throw new Error("Cleanup failed");
  } catch {
    console.error("Background worker temporarily unavailable; will retry.");
    if (process.argv.includes("--once")) process.exitCode = 1;
  }
  if (process.argv.includes("--once")) break;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 10_000);
    wake = () => { clearTimeout(timer); resolve(); };
    if (stopped) wake();
  });
}
