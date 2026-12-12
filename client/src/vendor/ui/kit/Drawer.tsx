import React from "react";
import { IconBtn } from "../primitives";
import { useFocusScope } from "./focus-scope";
import { OverlayPortal } from "./portal";

/** Props of {@link Drawer}. */
interface DrawerProps {
  width?: number;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose?: () => void;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  trapFocus?: boolean;
}

/**
 * Side drawer, rendered into `document.body` so an ancestor's opacity or stacking context cannot
 * dim it or paint over it. `trapFocus` is opt-in (default false, so existing drawers keep their
 * behaviour): when true the panel takes focus on open, Tab/Shift+Tab cycle inside it,
 * Escape calls `onClose`, and focus returns to the opener on unmount.
 * @param props The drawer props.
 * @returns The drawer portal.
 */
export function Drawer(props: DrawerProps) {
  return (
    <OverlayPortal>
      <DrawerOverlay {...props} />
    </OverlayPortal>
  );
}

/**
 * The drawer itself; mounted only once the portal renders, so the focus scope sees the panel.
 * @param props The drawer props.
 * @returns The overlay with the drawer panel.
 */
function DrawerOverlay({
  width = 720,
  title,
  subtitle,
  onClose,
  children,
  footer,
  trapFocus = false,
}: DrawerProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  useFocusScope(panelRef, trapFocus, onClose);

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", justifyContent: "flex-end", zIndex: 50 }}>
      <div
        onClick={onClose}
        style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.45)", animation: "ddfadein .15s ease" }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        {...(trapFocus ? { tabIndex: -1 } : {})}
        style={{
          outline: "none",
          position: "relative",
          width,
          maxWidth: "94%",
          background: "var(--bg-surface)",
          borderLeft: "1px solid var(--border-strong)",
          boxShadow: "var(--shadow-drawer)",
          display: "flex",
          flexDirection: "column",
          animation: "ddslidein .2s cubic-bezier(.2,.7,.3,1)",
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
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>{title}</div>
            {subtitle && (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>{subtitle}</div>
            )}
          </div>
          {onClose && <IconBtn icon="X" label="Close" onClick={onClose} />}
        </div>
        <div style={{ flex: 1, overflow: "auto", padding: 24 }}>{children}</div>
        {footer && (
          <div style={{ borderTop: "1px solid var(--border)", padding: "16px 24px", background: "var(--bg-primary)" }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
