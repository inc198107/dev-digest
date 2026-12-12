import React from "react";
import { createPortal } from "react-dom";

/** No-op subscription: whether we can portal never changes after the first client render. */
function subscribe(): () => void {
  return () => {};
}

/**
 * True once the component renders on the client outside hydration, false on the server and during
 * hydration — so a portal is never part of the server HTML and hydration never mismatches.
 * @returns Whether `document.body` is available as a portal target for this render.
 */
function useCanPortal(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Renders an overlay (modal, drawer) into `document.body`. Rendered in place, an overlay inherits
 * the stacking context and opacity of its ancestors: inside a dimmed (`opacity < 1`) finding card it
 * turned translucent and later cards painted and caught clicks above it. React events still bubble
 * through the React tree as before.
 * @param props.children The overlay to render.
 * @returns The portal, or nothing on the server and during hydration.
 */
export function OverlayPortal({ children }: { children: React.ReactNode }): React.ReactElement | null {
  const canPortal = useCanPortal();
  if (!canPortal) return null;
  return createPortal(children, document.body);
}
