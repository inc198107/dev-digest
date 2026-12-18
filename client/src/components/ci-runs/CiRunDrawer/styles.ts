import type { CSSProperties } from "react";

export const styles = {
  list: { display: "grid", gridTemplateColumns: "140px 1fr", gap: "10px 16px", margin: 0 } satisfies CSSProperties,
  term: { color: "var(--text-secondary)", fontSize: 12.5, margin: 0 } satisfies CSSProperties,
  def: { margin: 0, minWidth: 0, overflowWrap: "anywhere", whiteSpace: "pre-wrap" } satisfies CSSProperties,
  mono: { fontFamily: "var(--font-mono, monospace)" } satisfies CSSProperties,
  inline: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
};
