import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureRoot = resolve(root, "fixtures/demo/chen-yuanzhou");
const manifest = JSON.parse(readFileSync(resolve(fixtureRoot, "manifest.json"), "utf8"));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
function stableId(value) {
  const hex = digest(value);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function result(response, label) {
  if (response.error) throw new Error(`${label} failed (${response.error.code || response.error.status || "unknown"}).`);
  return response.data;
}
function row(response, label) {
  const data = result(response, label);
  const value = Array.isArray(data) ? data[0] : data;
  if (!value?.id) throw new Error(`${label} returned no record.`);
  return value;
}
function settings() {
  const env = {};
  for (const line of readFileSync(resolve(root, ".env.local"), "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  const url = new URL(env.SUPABASE_UPSTREAM_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)) {
    throw new Error("Demo seeding requires loopback Supabase.");
  }
  if (!env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new Error("Run dev:local to configure local Supabase first.");
  return { url: url.origin, key: env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
}
function loadFiles() {
  if (manifest.fictional !== true) throw new Error("Only explicitly fictional demo packs are accepted.");
  return manifest.items.map((item) => {
    if (item.kind === "text") return item;
    const path = resolve(fixtureRoot, item.file);
    if (!path.startsWith(fixtureRoot + sep)) throw new Error("Demo media must stay inside the fixture pack.");
    const bytes = readFileSync(path);
    if (bytes.length <= 44 || bytes.length > 50 * 1024 * 1024) throw new Error(`Invalid demo file: ${item.file}`);
    let durationMs = null;
    if (item.kind === "audio") {
      if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error("Demo audio must be PCM WAV.");
      let byteRate = 0, dataBytes = 0;
      for (let offset = 12; offset + 8 <= bytes.length;) {
        const tag = bytes.toString("ascii", offset, offset + 4), size = bytes.readUInt32LE(offset + 4);
        if (offset + 8 + size > bytes.length) throw new Error("Truncated WAV.");
        if (tag === "fmt " && size >= 16) byteRate = bytes.readUInt32LE(offset + 16);
        if (tag === "data") dataBytes += size;
        offset += 8 + size + (size % 2);
      }
      if (!byteRate || !dataBytes) throw new Error("Demo speech contains no audio samples.");
      durationMs = Math.round(dataBytes / byteRate * 1000);
    }
    return { ...item, bytes, sha256: digest(bytes), durationMs };
  });
}
async function seedItem(client, projectId, folder, prompt, item) {
  const captureId = stableId(`${manifest.id}:${projectId}:${item.key}:capture`);
  row(await client.rpc("create_capture", {
    target_project: projectId, capture_id: captureId, target_prompt: prompt.id,
    content: item.kind === "text" ? item.text : "", media_count: item.kind === "text" ? 0 : 1,
    capture_time: manifest.capturedAt,
  }), "Saving demo capture");
  if (item.kind === "text") return;
  const mediaId = stableId(`${manifest.id}:${projectId}:${item.key}:media`);
  const asset = row(await client.rpc("create_asset", {
    target_project: projectId, asset_kind: item.kind, capture_id: mediaId, asset_title: item.title,
    context: { capture_id: captureId, prompt_id: prompt.id, folder_id: folder.id, media_position: 0, demo_seed: manifest.id, synthetic: true },
    capture_time: manifest.capturedAt,
  }), "Preparing demo original");
  const objectKey = `${projectId}/${asset.id}/original`;
  const original = result(await client.from("asset_files").select("sha256,state").eq("asset_id", asset.id).eq("variant", "original").maybeSingle(), "Reading original receipt");
  if (original && original.sha256 !== item.sha256) throw new Error("Existing demo original differs; use a new seed version.");
  if (!original) {
    const upload = await client.storage.from("fabula-assets").upload(objectKey, item.bytes, { contentType: item.mime, upsert: false });
    if (upload.error) {
      // A previous interrupted seed may already have uploaded the same immutable file.
      const recovered = result(await client.storage.from("fabula-assets").download(objectKey), "Recovering demo upload");
      if (digest(Buffer.from(await recovered.arrayBuffer())) !== item.sha256) throw new Error("Stored original differs from the demo fixture.");
    }
  }
  result(await client.rpc("complete_asset_upload", {
    target_asset: asset.id, target_object_key: objectKey, file_mime: item.mime,
    file_bytes: item.bytes.length, file_sha256: item.sha256, audio_duration_ms: item.durationMs,
  }), "Verifying demo upload");
  result(await client.rpc("attach_capture_media", { target_capture: captureId, media_capture_id: mediaId, media_position: 0 }), "Linking demo original");
  const downloaded = result(await client.storage.from("fabula-assets").download(objectKey), "Checking stored original");
  if (digest(Buffer.from(await downloaded.arrayBuffer())) !== item.sha256) throw new Error("Demo original hash check failed.");
}
async function main() {
  const files = loadFiles();
  const config = settings();
  const email = process.env.FABULA_DEMO_EMAIL, password = process.env.FABULA_DEMO_PASSWORD;
  if (email !== "demo@fabula.test" || !password) throw new Error("Set the local FABULA_DEMO_EMAIL and FABULA_DEMO_PASSWORD (README demo account).");
  const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = result(await client.auth.signInWithPassword({ email, password }), "Local demo sign-in");
  const project = row(await client.from("projects").select("id,title").eq("created_by", login.user.id).eq("title", "Fabula Demo Project").eq("status", "active").single(), "Finding local demo project");
  result(await client.rpc("ensure_interview_folders", { target_project: project.id }), "Preparing demo folders");
  result(await client.rpc("set_project_ai_enabled", { target_project: project.id, enabled: false }), "Disabling demo transcription");
  const folders = result(await client.from("folders").select("id,step_key").eq("project_id", project.id).eq("stage", "assets"), "Loading demo folders");
  const prompts = new Map();
  for (const item of files) {
    const folder = folders.find((f) => f.step_key === item.folder);
    if (!folder) throw new Error(`Missing folder: ${item.folder}`);
    if (!prompts.has(folder.id)) prompts.set(folder.id, row(await client.rpc("save_interview_prompt", {
      target_folder: folder.id, question_text: "这段回忆中，有什么细节一直留在你心里？", question_source: "fallback",
    }), "Preparing demo prompt"));
    await seedItem(client, project.id, folder, prompts.get(folder.id), item);
    console.log(`Saved ${item.kind}: ${item.key}`);
  }
  const captureIds = files.map((item) => stableId(`${manifest.id}:${project.id}:${item.key}:capture`));
  const captures = result(await client.from("capture_assets").select("id").in("id", captureIds), "Checking demo captures");
  const media = result(await client.from("capture_media").select("asset_id").in("capture_id", captureIds), "Checking demo attachments");
  const assets = result(await client.from("assets").select("id,state,current_transcript_id").in("id", media.map((item) => item.asset_id)), "Checking demo sources");
  const jobs = result(await client.from("jobs").select("id").eq("project_id", project.id).eq("type", "transcribe").in("input_refs->>asset_id", media.map((item) => item.asset_id)), "Checking demo transcription queue");
  if (captures.length !== files.length || media.length !== files.filter((item) => item.kind !== "text").length || assets.length !== media.length || assets.some((asset) => asset.state !== "ready" || asset.current_transcript_id) || jobs.length) {
    throw new Error("Demo verification failed: expected separate captures, ready originals and no transcription.");
  }
  console.log(`Ready: ${captures.length} independent demo items in ${project.title}. ${assets.length} originals downloaded and SHA-256 verified; no transcription jobs.`);
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Demo seed failed."); process.exitCode = 1; });
