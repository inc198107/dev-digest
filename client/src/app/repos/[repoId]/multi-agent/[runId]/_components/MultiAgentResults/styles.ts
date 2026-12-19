import type { CSSProperties } from "react";

/** Co-located styles of the multi-agent results page. */
export const s = {
  page: { display: "flex", flexDirection: "column", gap: 18, padding: "24px 32px 44px" } satisfies CSSProperties,
  header: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  title: { margin: 0, fontSize: 22, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  subtitle: { margin: 0, fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  meta: { margin: 0, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  retryOf: { margin: 0, fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", fontSize: 14 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
  center: { display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "40px 24px" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
  } satisfies CSSProperties,
  switchGroup: {
    display: "inline-flex",
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
  } satisfies CSSProperties,
  radio: (on: boolean): CSSProperties => ({
    padding: "6px 14px",
    fontSize: 13.5,
    border: 0,
    cursor: "pointer",
    color: on ? "var(--text-primary)" : "var(--text-secondary)",
    background: on ? "var(--bg-hover)" : "transparent",
    fontWeight: on ? 600 : 400,
  }),
};
