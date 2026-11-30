"use client";

import { useEffect, type ReactNode } from "react";

/** The shared close glyph; same 1.4 stroke as the Spatial toolbar icons. */
export function CloseButton({ label, onClick, autoFocus }: { label: string; onClick: () => void; autoFocus?: boolean }) {
  return <button type="button" autoFocus={autoFocus} aria-label={label} title={label} className="fb-icon-btn" onClick={onClick}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  </button>;
}

/**
 * A right-hand glass panel that matches the Spatial Phases panel: title row with
 * a round close control, optional actions beside it, Escape to dismiss.
 * Compose the body from .fb-panel-body, .fb-row and .fb-panel-footer.
 */
export default function Panel({ label, title, closeLabel, onClose, actions, autoFocusClose, dialog, className = "", children }: {
  label: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  actions?: ReactNode;
  autoFocusClose?: boolean;
  /** Non-modal dialog semantics for panels that hold a form. */
  dialog?: boolean;
  className?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (event.target as HTMLElement | null)?.closest("input,textarea,select,[contenteditable]")) return;
      onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);

  return <aside aria-label={label} {...(dialog && { role: "dialog", "aria-modal": false })} className={`floating animate-pop fb-panel ${className}`}>
    <header className="fb-panel-header">
      <h2 className="fb-panel-title">{title}</h2>
      <div className="flex items-center gap-1">
        {actions}
        <CloseButton label={closeLabel} onClick={onClose} autoFocus={autoFocusClose} />
      </div>
    </header>
    {children}
  </aside>;
}
