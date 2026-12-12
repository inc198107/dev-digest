import React from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open focus traps in mount order; only the last one (the topmost dialog) reacts to the keyboard. */
const trapStack: symbol[] = [];

/**
 * Handles Escape and Tab for one trap. Runs from a document-level listener, so it keeps
 * working when the focused control inside the panel became disabled or unmounted and focus
 * fell to `body`.
 * @param e native keydown event
 * @param panel the `role="dialog"` element
 * @param onClose called on Escape
 */
function handleKey(e: KeyboardEvent, panel: HTMLElement, onClose?: () => void): void {
  if (e.key === "Escape") {
    e.stopPropagation();
    onClose?.();
    return;
  }
  if (e.key !== "Tab") return;
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) {
    e.preventDefault();
    panel.focus();
    return;
  }
  const active = document.activeElement;
  if (!active || !panel.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && (active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Opt-in focus management for a dialog panel: focuses the panel on mount, restores focus to
 * the previously focused element on unmount, and keeps Tab inside the panel and Escape mapped
 * to `onClose` through a document-level keydown listener. With stacked traps only the topmost
 * one reacts, so one Escape closes one dialog.
 * @param panelRef ref of the `role="dialog"` element
 * @param enabled when false the hook does nothing
 * @param onClose called on Escape
 */
export function useFocusScope(
  panelRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  onClose?: () => void,
) {
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => {
    onCloseRef.current = onClose;
  });

  React.useEffect(() => {
    if (!enabled) return;
    const id = Symbol("focus-trap");
    trapStack.push(id);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    /**
     * Document keydown listener of this trap; ignored unless this trap is the topmost.
     * @param e native keydown event
     */
    const onKeyDown = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel || trapStack[trapStack.length - 1] !== id) return;
      handleKey(e, panel, onCloseRef.current);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const at = trapStack.indexOf(id);
      if (at >= 0) trapStack.splice(at, 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [enabled, panelRef]);
}
