"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const HostContext = createContext<HTMLElement | null>(null);

/** One place for transient status and problem lines above the bottom controls, so they stack instead of overlapping. */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  return <HostContext.Provider value={host}>{children}<div ref={setHost} className="fb-notices" /></HostContext.Provider>;
}

export default function Notice({ role = "status", children }: { role?: "status" | "alert"; children: ReactNode }) {
  const host = useContext(HostContext);
  if (!host) return null;
  return createPortal(<div role={role} className="floating fb-notice animate-pop">{children}</div>, host);
}
