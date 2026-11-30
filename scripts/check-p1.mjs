import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const testFile = process.argv.includes("--themes") ? "theme-folders.sql" : process.argv.includes("--notes") ? "note-assets.sql" : process.argv.includes("--ownership") ? "fragment-ownership.sql" : process.argv.includes("--development") ? "development.sql" : process.argv.includes("--spatial-story") ? "spatial-story.sql" : process.argv.includes("--story") ? "story.sql" : process.argv.includes("--asset-items") ? "asset-items.sql" : process.argv.includes("--folders") ? "folders.sql" : process.argv.includes("--ab") ? "ab.sql" : process.argv.includes("--p3") ? "p3.sql" : process.argv.includes("--p2") ? "asset-items.sql" : "p1.sql";
const result = spawnSync("docker", ["exec", "-i", "supabase_db_fabula_white_board", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
  input: readFileSync(new URL(`../supabase/tests/${testFile}`, import.meta.url)),
  encoding: "utf8",
});
if (result.error) { console.error("Start local Supabase and Docker before running P1 checks."); process.exitCode=1; }
else { process.stdout.write(result.stdout); process.stderr.write(result.stderr); process.exitCode=result.status || 0; }
