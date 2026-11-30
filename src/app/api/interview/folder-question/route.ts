import { createClient } from "@supabase/supabase-js";
import { prepareInterviewQuestion } from "@/lib/server/interviewQuestion";
import { error, ok } from "@/lib/server/api";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return error("UNAUTHORIZED", "Sign in first", 401);
  const upstream = process.env.SUPABASE_UPSTREAM_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!upstream || !key) return error("UNAVAILABLE", "Database is not configured", 503);
  const client = createClient(upstream, key, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user } = await client.auth.getUser();
  if (!user.user) return error("UNAUTHORIZED", "Sign in first", 401);
  const body = await request.json().catch(() => null);
  if (typeof body?.folderId !== "string") return error("BAD_REQUEST", "Choose a folder");
  const { data: folder } = await client.from("folders").select("id,title,stage,project_id,theme_key,description").eq("id", body.folderId).eq("stage", "assets").is("deleted_at",null).maybeSingle();
  if (!folder) return error("NOT_FOUND", "Folder not found", 404);
  const { data: member } = await client.from("project_members").select("role").eq("project_id",folder.project_id).eq("user_id",user.user.id).is("revoked_at",null).maybeSingle();
  if (!member || member.role === "viewer") return error("FORBIDDEN", "Capture permission required", 403);
  const { data: existing } = await client.from("interview_prompts").select("id,question,source").eq("folder_id", folder.id).maybeSingle();
  if (existing) return ok(existing);
  const {data:project}=await client.from("projects").select("ai_enabled,demo_mode").eq("id",folder.project_id).maybeSingle();
  const {question,source}=await prepareInterviewQuestion({cardName:folder.title,themeKey:folder.theme_key,description:folder.description},!!project?.ai_enabled&&!project.demo_mode);
  const saved = await client.rpc("save_interview_prompt", { target_folder: folder.id, question_text: question, question_source: source });
  if (saved.error) return error("SAVE_FAILED", "Could not save the interview question. Please retry.", 503);
  return ok(saved.data);
}
