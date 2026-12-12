import React from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Opt-in focus management for a dialog panel: focuses the panel on mount and
 * restores focus to the previously focused element on unmount.
 * @param panelRef ref of the `role="dialog"` element
 * @param enabled when false the hook does nothing
 */
export function useFocusScope(panelRef: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  React.useEffect(() => {
    if (!enabled) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [enabled, panelRef]);
}

/**
 * Builds a keydown handler that keeps Tab inside the panel and maps Escape to `onClose`.
 * @param panelRef ref of the `role="dialog"` element
 * @param onClose called on Escape
 * @returns keydown handler for the panel
 */
export function focusScopeKeyDown(
  panelRef: React.RefObject<HTMLDivElement | null>,
  onClose?: () => void,
): (e: React.KeyboardEvent<HTMLDivElement>) => void {
  return (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose?.();
      return;
    }
    if (e.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      e.preventDefault();
      panel.focus();
      return;
    }
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
}
