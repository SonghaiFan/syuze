import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolate Quick Tunnel from any existing named-tunnel configuration.
export function startMobileTunnel(port, onExit) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "fabula-tunnel-"));
  const config = path.join(directory, "config.yml");
  writeFileSync(config, "{}\n");
  const child = spawn("cloudflared", [
    "tunnel", "--config", config, "--no-autoupdate",
    "--url", `http://127.0.0.1:${port}`,
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let stopping = false;
  let ready = false;
  let logs = "";
  const stop = () => {
    stopping = true;
    child.kill("SIGTERM");
  };
  const origin = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stop();
      reject(new Error("HTTPS tunnel timed out. Check your internet connection and retry."));
    }, 90_000);
    const read = (chunk) => {
      logs = (logs + chunk.toString()).slice(-32_768);
      const url = logs.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0];
      if (!ready && url && logs.includes("Registered tunnel connection")) {
        ready = true;
        clearTimeout(timeout);
        resolve(url);
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", () => {
      clearTimeout(timeout);
      rmSync(directory, { recursive: true, force: true });
      reject(new Error("Could not start cloudflared. Install it before running dev:mobile."));
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      rmSync(directory, { recursive: true, force: true });
      if (!ready) reject(new Error(`HTTPS tunnel exited before connecting (code ${code}).`));
      if (!stopping) onExit();
    });
  });
  return { origin, stop };
}
