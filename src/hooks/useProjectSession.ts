"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface ProjectSession {
  client: SupabaseClient;
  user: User;
  projectId: string;
  projectTitle: string;
}

export function useProjectSession() {
  const generation = useRef(0);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [project, setProject] = useState<{ id: string; title: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProject = useCallback(async (supabase: SupabaseClient, currentUser: User) => {
    const requestGeneration = ++generation.current;
    setError(null);
    const selectedId = localStorage.getItem(`fabula-project:${currentUser.id}`);
    if (selectedId) {
      const selected = await supabase.from("projects").select("id,title").eq("id", selectedId).eq("status", "active").maybeSingle();
      if (requestGeneration !== generation.current) return;
      if (selected.data) {
        setProject(selected.data);
        setUser(currentUser);
        return;
      }
    }
    const { data, error: projectError } = await supabase.rpc("create_personal_project", {
      project_title: "Fabula Family Memories",
    });
    if (requestGeneration !== generation.current) return;
    if (projectError) {
      setReady(true);
      setError(projectError.message);
      return;
    }
    const result = Array.isArray(data) ? data[0] : data;
    if (result && typeof result.id === "string") {
      setProject({ id: result.id, title: result.title || "Family memories" });
      setUser(currentUser);
    } else {
      setError("Could not load your Fabula project.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    let supabase: SupabaseClient;
    try {
      supabase = getSupabaseBrowserClient();
    } catch (clientError) {
      setError(clientError instanceof Error ? clientError.message : "Supabase is not configured");
      setReady(true);
      return;
    }
    setClient(supabase);
    void supabase.auth.getSession().then(({ data, error: authError }) => {
      if (!active) return;
      if (authError) setError(authError.message);
      if (data.session?.user) void loadProject(supabase, data.session.user);
      else setReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) {
        setReady(false);
        window.setTimeout(() => { if (active) void loadProject(supabase, session.user); }, 0);
      } else {
        generation.current++;
        setUser(null);
        setProject(null);
        setReady(true);
      }
    });
    return () => {
      active = false;
      generation.current++;
      listener.subscription.unsubscribe();
    };
  }, [loadProject]);

  useEffect(() => {
    if (user && project) setReady(true);
  }, [user, project]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!client) throw new Error("Authentication is not ready");
    const { error: authError } = await client.auth.signInWithPassword({ email, password });
    if (authError) throw authError;
  }, [client]);

  const signUp = useCallback(async (email: string, password: string) => {
    if (!client) throw new Error("Authentication is not ready");
    const { data, error: authError } = await client.auth.signUp({ email, password });
    if (authError) throw authError;
    return Boolean(data.session);
  }, [client]);

  const signOut = useCallback(async () => {
    if (!client) return;
    const { error: authError } = await client.auth.signOut();
    if (authError) throw authError;
  }, [client]);

  const selectProject = useCallback(async (projectId: string) => {
    if (!client || !user) return;
    const { data, error: projectError } = await client.from("projects").select("id,title").eq("id", projectId).eq("status", "active").single();
    if (projectError) throw new Error(projectError.message);
    generation.current++;
    localStorage.setItem(`fabula-project:${user.id}`, data.id);
    setProject(data);
  }, [client, user]);

  const projectSession = client && user && project
    ? { client, user, projectId: project.id, projectTitle: project.title }
    : null;

  return { client, user, project, projectSession, ready, error, signIn, signUp, signOut, selectProject };
}
