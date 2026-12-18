/* toast.tsx — A6 cross-cutting: system-level notifications.
   Error UX taxonomy: system errors → toast (here); form errors → inline;
   critical → full-screen (ErrorState fullScreen). */
"use client";

import React from "react";

type ToastKind = "success" | "error" | "info";

/** A button rendered inside a toast; clicking it runs `onClick` and dismisses the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** Optional extras for a toast. */
export interface ToastOptions {
  /** Action buttons; a toast with actions lives 8 s and pauses while hovered or focused. */
  actions?: ToastAction[];
}

interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  actions: ToastAction[];
}

interface ToastApi {
  toast: (message: string, kind?: ToastKind, opts?: ToastOptions) => void;
  success: (m: string, opts?: ToastOptions) => void;
  error: (m: string, opts?: ToastOptions) => void;
  info: (m: string, opts?: ToastOptions) => void;
}

const ToastCtx = React.createContext<ToastApi | null>(null);

const DEFAULT_TTL_MS = 4000;
const ACTION_TTL_MS = 8000;

export function useToast(): ToastApi {
  const ctx = React.useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}

/* Module-level bridge so non-React code (e.g. the React Query cache) can raise
   toasts without the hook. The mounted <ToastProvider> registers its pusher. */
type Pusher = (message: string, kind?: ToastKind, opts?: ToastOptions) => void;
let activePusher: Pusher | null = null;
export const notify = {
  toast: (m: string, k?: ToastKind, o?: ToastOptions) => activePusher?.(m, k, o),
  success: (m: string, o?: ToastOptions) => activePusher?.(m, "success", o),
  error: (m: string, o?: ToastOptions) => activePusher?.(m, "error", o),
  info: (m: string, o?: ToastOptions) => activePusher?.(m, "info", o),
};

const COLORS: Record<ToastKind, { bg: string; border: string; icon: string }> = {
  success: { bg: "var(--ok-bg, #052e1c)", border: "var(--ok)", icon: "✓" },
  error: { bg: "var(--crit-bg, #2e0a0a)", border: "var(--crit)", icon: "✕" },
  info: { bg: "var(--bg-elevated)", border: "var(--border-strong)", icon: "ℹ" },
};

/**
 * One toast. Owns its dismiss timer: it runs for `ttl` ms and is paused while the
 * pointer is over the toast or focus is inside it (WCAG 2.2.1), restarting with the
 * remaining time afterwards.
 * @param props.toast the toast to render
 * @param props.onDismiss removes the toast from the stack
 */
function ToastItem({ toast: t, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  const c = COLORS[t.kind];
  const ttl = t.actions.length ? ACTION_TTL_MS : DEFAULT_TTL_MS;
  const remaining = React.useRef(ttl);
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const paused = hovered || focused;

  React.useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(t.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, onDismiss, t.id]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "12px 16px",
        borderRadius: 9,
        background: c.bg,
        border: `1px solid ${c.border}`,
        color: "var(--text-primary)",
        fontSize: 14,
        boxShadow: "0 6px 24px rgba(0,0,0,0.3)",
        animation: "ddToastIn .16s ease-out",
      }}
    >
      <span style={{ color: c.border, fontWeight: 700 }}>{c.icon}</span>
      <span style={{ flex: 1 }}>{t.message}</span>
      {t.actions.map((a) => (
        <button
          key={a.label}
          type="button"
          onClick={() => {
            a.onClick();
            onDismiss(t.id);
          }}
          style={{
            background: "none",
            border: "1px solid var(--border-strong)",
            borderRadius: 6,
            color: "var(--accent)",
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 600,
            padding: "3px 10px",
          }}
        >
          {a.label}
        </button>
      ))}
      <button
        onClick={() => onDismiss(t.id)}
        style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 16 }}
        aria-label="Dismiss"
      >
        ×
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<Toast[]>([]);
  const seq = React.useRef(1);

  const dismiss = React.useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = React.useCallback((message: string, kind: ToastKind = "info", opts?: ToastOptions) => {
    const id = seq.current++;
    setItems((prev) => [...prev, { id, kind, message, actions: opts?.actions ?? [] }]);
  }, []);

  const api = React.useMemo<ToastApi>(
    () => ({
      toast: push,
      success: (m, o) => push(m, "success", o),
      error: (m, o) => push(m, "error", o),
      info: (m, o) => push(m, "info", o),
    }),
    [push],
  );

  // Expose this provider's pusher to the module-level `notify` bridge.
  React.useEffect(() => {
    activePusher = push;
    return () => {
      if (activePusher === push) activePusher = null;
    };
  }, [push]);

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div
        style={{
          position: "fixed",
          bottom: 20,
          right: 20,
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          maxWidth: 380,
        }}
        role="status"
        aria-live="polite"
      >
        {items.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
