"use client";

import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import ProjectBoardBoundary from "./ProjectBoardBoundary";
import { useProjectSession } from "@/hooks/useProjectSession";
import type { ProjectSession } from "@/hooks/useProjectSession";
import { useT } from "@/lib/i18n/LocaleProvider";
import { BrandWordmark } from "./ui/Brand";
import LanguageToggle from "@/lib/i18n/LanguageToggle";

type ActiveProjectSession = ProjectSession & { onSignOut: () => Promise<void>; selectProject: (id: string) => Promise<void> };
const ProjectSessionContext = createContext<ActiveProjectSession | null>(null);

export function useActiveProjectSession() {
  const session = useContext(ProjectSessionContext);
  if (!session) throw new Error("This view must be inside ProjectGate");
  return session;
}

export function ProjectGate({ children, withBoard = true }: { children: ReactNode; withBoard?: boolean }) {
  const session = useProjectSession();
  const { t } = useT();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (mode === "sign-up") {
        const signedIn = await session.signUp(email.trim(), password);
        setMessage(signedIn ? "Account created. Opening your project…" : "Account created. Check your email to finish signing in.");
      } else {
        await session.signIn(email.trim(), password);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not authenticate");
    } finally {
      setBusy(false);
    }
  };

  if (session.projectSession) {
    const value = { ...session.projectSession, onSignOut: session.signOut, selectProject: session.selectProject };
    return <ProjectSessionContext.Provider key={`${value.user.id}:${value.projectId}`} value={value}>{withBoard ? <ProjectBoardBoundary identity={`${value.user.id}:${value.projectId}`}>{children}</ProjectBoardBoundary> : children}</ProjectSessionContext.Provider>;
  }

  return (
    <main className="app-canvas flex min-h-screen flex-col items-center justify-center px-6 py-10 text-[var(--foreground)]">
      {/* iOS Chrome injects __gcruniqueid on form/input elements before hydration.
          Tolerate those shallow attribute differences while retaining child checks. */}
      <form suppressHydrationWarning onSubmit={submit} className="w-full max-w-[22rem] animate-rise">
        <BrandWordmark className="auth-brand" />
        <h1 className="font-serif-display mt-10 text-[2rem] leading-tight">{mode === "sign-in" ? t("Welcome back.") : t("Begin a story.")}</h1>
        <p className="mt-3 text-[13px] leading-6 text-[var(--muted)]">{t("Use one account on your phone and desktop.")}</p>
        <div className="mt-8 space-y-3">
          <input aria-label={t("Email")} placeholder={t("Email")} suppressHydrationWarning required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="input" />
          <input aria-label={t("Password")} placeholder={t("Password")} suppressHydrationWarning required minLength={8} type="password" autoComplete={mode === "sign-in" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} className="input" />
        </div>
        {(message || session.error) && <p role="status" className="mt-4 text-[13px] text-[var(--signal)]">{t(message || session.error || "")}</p>}
        <button disabled={busy || !session.client || !session.ready} className="btn btn-primary btn-lg mt-6 w-full">
          {busy ? t("Please wait…") : mode === "sign-in" ? t("Sign in") : t("Create account")}
        </button>
        <button type="button" onClick={() => { setMode(mode === "sign-in" ? "sign-up" : "sign-in"); setMessage(null); }} className="mt-5 w-full text-center text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--foreground)]">
          {mode === "sign-in" ? t("New here? Create an account") : t("Have an account? Sign in")}
        </button>
        <LanguageToggle className="mt-3 w-full text-center text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" />
      </form>
    </main>
  );
}
