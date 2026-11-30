// Resets the local demo account to its starting point: the Blue Boat originals, loose on the Assets board.
// Organizing, Fragments, Plots and the Memoir are the visitor's to make (AI drafting is a TODO; see
// src/domain/story/draft.ts). Earlier demo projects are archived, never deleted. Local Supabase only.
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { seedBlueboat } from "./lib/blueboat-seed.mjs";

const email = process.env.FABULA_DEMO_EMAIL || "demo@fabula.test";
const password = process.env.FABULA_DEMO_PASSWORD || "FabulaDemo2026!";
const status = spawnSync("supabase", ["status", "-o", "json"], { encoding: "utf8" });
if (status.error || status.status !== 0) throw new Error("Could not read local Supabase. Is Docker running?");
const stack = JSON.parse(status.stdout);
const apiUrl = new URL(stack.API_URL);
if (!["127.0.0.1", "localhost", "[::1]"].includes(apiUrl.hostname)) throw new Error("Demo reset requires loopback Supabase.");
const anon = stack.ANON_KEY || stack.PUBLISHABLE_KEY, service = stack.SERVICE_ROLE_KEY || stack.SECRET_KEY;
const options = { auth: { persistSession: false, autoRefreshToken: false } };

const admin = createClient(apiUrl.origin, service, options);
const listing = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
const user = listing.data?.users?.find(u => u.email?.toLowerCase() === email);
if (!user) throw new Error("No local demo account. Run npm run dev:local once first.");

const archived = await admin.from("projects").update({ status: "archived" }).eq("created_by", user.id).eq("status", "active").select("id");
if (archived.error) throw new Error(`Archiving earlier demo projects failed (${archived.error.code || "unknown"}).`);

const client = createClient(apiUrl.origin, anon, options);
const login = await client.auth.signInWithPassword({ email, password });
if (login.error) throw new Error("Local demo login failed.");
await seedBlueboat(client, "personal");
console.log(`Demo reset: ${archived.data.length} earlier project(s) archived; Blue Boat originals are loose on the Assets board.`);
