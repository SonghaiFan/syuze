import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { startMobileTunnel } from "./mobile-tunnel.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const demoEmail = "demo@fabula.test";
const demoPassword = "FabulaDemo2026!";
const mobile = process.argv.includes("--mobile");
const seedOnly = process.argv.includes("--seed-only");
let server;
let worker;
let tunnel;
let stopping = false;
function stop(code = 0) {
  stopping = true;
  process.exitCode = code;
  tunnel?.stop();
  server?.kill("SIGTERM");
  worker?.kill("SIGTERM");
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

function runSupabase(args, label) {
  const result = spawnSync("supabase", args, { cwd: root, encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(`${label} failed. Check that Docker Desktop is running, then run the Supabase command manually for details.`);
  }
  return result.stdout.trim();
}

function writeLocalEnv(values) {
  const envPath = path.join(root, ".env.local");
  let contents = "";
  try {
    contents = readFileSync(envPath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const matcher = new RegExp(`^${key}=.*$`, "m");
    if (matcher.test(contents)) contents = contents.replace(matcher, line);
    else contents = `${contents.replace(/\s*$/, "")}${contents ? "\n" : ""}${line}\n`;
  }
  writeFileSync(envPath, contents, { encoding: "utf8", mode: 0o600 });
}

function adminHeaders(serviceRoleKey) {
  return {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    "content-type": "application/json",
  };
}

async function requestJson(url, options, label) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${label} failed (HTTP ${response.status}).`);
  return body;
}

async function ensureDemoAccount(apiUrl, anonKey, serviceRoleKey) {
  const usersUrl = new URL("/auth/v1/admin/users?page=1&per_page=1000", apiUrl);
  const listing = await requestJson(usersUrl, { headers: adminHeaders(serviceRoleKey) }, "Listing local users");
  const existing = listing.users?.find((user) => user.email?.toLowerCase() === demoEmail);
  let user;
  if (existing) {
    user = await requestJson(new URL(`/auth/v1/admin/users/${existing.id}`, apiUrl), {
      method: "PUT",
      headers: adminHeaders(serviceRoleKey),
      body: JSON.stringify({ email: demoEmail, password: demoPassword, email_confirm: true }),
    }, "Updating the local demo account");
  } else {
    user = await requestJson(new URL("/auth/v1/admin/users", apiUrl), {
      method: "POST",
      headers: adminHeaders(serviceRoleKey),
      body: JSON.stringify({
        email: demoEmail,
        password: demoPassword,
        email_confirm: true,
        user_metadata: { display_name: "Fabula Demo", account_type: "local_demo" },
      }),
    }, "Creating the local demo account");
  }

  const login = await requestJson(new URL("/auth/v1/token?grant_type=password", apiUrl), {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ email: demoEmail, password: demoPassword }),
  }, "Signing in to the local demo account");

  // No personal project here: the seeded demo project is the only one, so signing in lands on the loose originals.
  return user;
}

async function main() {
  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be between 1 and 65535.");
  // Never tunnel an unrelated process already occupying this port.
  if(!seedOnly) await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Port ${port} is in use. Stop that app or set PORT to another port.`)));
    probe.listen(port, "0.0.0.0", () => probe.close(resolve));
  });
  console.log("Starting local Supabase and applying pending migrations…");
  runSupabase(["start"], "Starting local Supabase");
  runSupabase(["migration", "up", "--local"], "Applying local database migrations");

  const stack = JSON.parse(runSupabase(["status", "-o", "json"], "Reading local Supabase status"));
  const apiUrl = stack.API_URL;
  const anonKey = stack.ANON_KEY || stack.PUBLISHABLE_KEY;
  const serviceRoleKey = stack.SERVICE_ROLE_KEY || stack.SECRET_KEY;
  if (!apiUrl || !anonKey || !serviceRoleKey) {
    throw new Error("Local Supabase did not return the required API settings.");
  }
  const apiHost = new URL(apiUrl).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(apiHost)) {
    throw new Error("Refusing to provision a demo account outside local Supabase.");
  }

  writeLocalEnv({
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_UPSTREAM_URL: apiUrl,
  });
  await ensureDemoAccount(apiUrl, anonKey, serviceRoleKey);
  if (stopping) return;
  if(seedOnly){console.log("Local demo account ready.");return;}

  await new Promise((resolve, reject) => {
    const demo = spawn(process.execPath, ["scripts/seed-blueboat.mjs"], {
      cwd: root, stdio: "inherit", env: { ...process.env, FABULA_DEMO_EMAIL: demoEmail, FABULA_DEMO_PASSWORD: demoPassword },
    });
    demo.once("error", reject);
    demo.once("exit", code => code === 0 ? resolve() : reject(new Error("Blue boat demo setup failed.")));
  });
  if (stopping) return;

  worker = spawn(process.execPath, ["scripts/upload-worker.mjs"], {
    cwd: root, stdio: "inherit",
    env: { ...process.env, SUPABASE_UPSTREAM_URL: apiUrl, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey },
  });
  worker.once("error", () => { console.error("Background worker could not start."); stop(1); });
  worker.once("exit", () => { if (!stopping) { console.error("Background worker stopped."); stop(1); } });

  let publicOrigin;
  if (mobile) {
    console.log("Connecting the temporary HTTPS tunnel…");
    tunnel = startMobileTunnel(port, () => {
      console.error("HTTPS tunnel stopped; shutting down the app. Run npm run dev:mobile to reconnect.");
      stop(1);
    });
    publicOrigin = await tunnel.origin;
    if (stopping) return;
  }

  console.log("Local demo account ready:");
  console.log(`  Email: ${demoEmail}`);
  console.log(`  Password: ${demoPassword}`);
  console.log(`Starting Fabula on port ${process.env.PORT || "3000"}; use the Ready URL printed by the server …`);

  server = spawn(process.execPath, ["server.js"], {
    cwd: root,
    stdio: ["inherit", mobile ? "pipe" : "inherit", "inherit"],
    env: {
      ...process.env,
      HTTPS: mobile ? "0" : (process.env.HTTPS ?? "0"),
      NODE_ENV: "development",
      ...(publicOrigin ? {
        NEXT_PUBLIC_MOBILE_ORIGIN: publicOrigin,
        ALLOWED_DEV_ORIGINS: [process.env.ALLOWED_DEV_ORIGINS, new URL(publicOrigin).hostname].filter(Boolean).join(","),
      } : {}),
    },
  });
  if (publicOrigin) {
    let output = "";
    let announced = false;
    server.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      output = (output + chunk.toString()).slice(-4096);
      if (!announced && output.includes("> Ready on ")) {
        announced = true;
        console.log(`\nDesktop: ${publicOrigin}/desktop\nPhone:   ${publicOrigin}/mobile`);
        console.log("Sign in with the demo account on both devices. The desktop QR code uses this HTTPS address.");
        console.log("Temporary public demo link. Keep this terminal open; Ctrl-C stops the app and tunnel.\n");
      }
    });
  }
  server.once("error", () => {
    console.error("Could not start the Fabula server.");
    stop(1);
  });
  server.on("exit", (code, signal) => {
    stop(stopping ? process.exitCode : (signal ? 1 : (code ?? 1)));
  });
}

main().catch((error) => {
  console.error(`Local startup failed: ${error.message}`);
  stop(1);
});
