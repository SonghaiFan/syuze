import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createClient} from "@supabase/supabase-js";
import {seedBlueboat} from "./lib/blueboat-seed.mjs";
const root=process.cwd();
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

async function main(){const config=settings();const client=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false}});const login=await client.auth.signInWithPassword({email:process.env.FABULA_DEMO_EMAIL||"demo@fabula.test",password:process.env.FABULA_DEMO_PASSWORD||"FabulaDemo2026!"});if(login.error)throw Error("Local demo login failed");await seedBlueboat(client,"personal");console.log("Ready: demo account has the Blue Boat originals, loose on the Assets board. Organizing and drafting are the visitor's; no AI calls.");}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
