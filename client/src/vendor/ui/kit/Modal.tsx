import React from "react";
import { IconBtn } from "../primitives";
import { useFocusScope } from "./focus-scope";
import { OverlayPortal } from "./portal";

/** Props of {@link Modal}. */
interface ModalProps {
  width?: number;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose?: () => void;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  trapFocus?: boolean;
}

/**
 * Centered dialog, rendered into `document.body` so an ancestor's opacity or stacking context
 * cannot dim it or paint over it. `trapFocus` is opt-in (default false, so existing modals keep their
 * behaviour): when true the panel takes focus on open, Tab/Shift+Tab cycle inside it,
 * Escape calls `onClose`, focus returns to the opener on unmount, and the title labels the dialog.
 * @param props The dialog props.
 * @returns The dialog portal.
 */
export function Modal(props: ModalProps) {
  return (
    <OverlayPortal>
      <ModalOverlay {...props} />
    </OverlayPortal>
  );
}

/**
 * The dialog itself; mounted only once the portal renders, so the focus scope sees the panel.
 * @param props The dialog props.
 * @returns The overlay with the dialog panel.
 */
function ModalOverlay({
  width = 720,
  title,
  subtitle,
  onClose,
  children,
  footer,
  trapFocus = false,
}: ModalProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  useFocusScope(panelRef, trapFocus, onClose);

  return (
    <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", zIndex: 50, padding: 28 }}>
      <div
        onClick={onClose}
        style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)", animation: "ddfadein .15s ease" }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        {...(trapFocus ? { tabIndex: -1 } : {})}
        style={{
          outline: "none",
          position: "relative",
          width,
          maxWidth: "100%",
          maxHeight: "92%",
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          borderRadius: 14,
          boxShadow: "var(--shadow-modal)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "ddpop .18s ease",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 14,
            padding: "18px 24px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ flex: 1 }}>
            <div id={titleId} style={{ fontSize: 16, fontWeight: 700 }}>
              {title}
            </div>
            {subtitle && (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>{subtitle}</div>
            )}
          </div>
          {onClose && <IconBtn icon="X" label="Close" onClick={onClose} />}
        </div>
        <div style={{ flex: 1, overflow: "auto" }}>{children}</div>
        {footer && (
          <div style={{ borderTop: "1px solid var(--border)", padding: "16px 24px", background: "var(--bg-surface)" }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
