import type { CSSProperties } from "react";

export const styles = {
  page: { padding: "24px 28px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 } satisfies CSSProperties,
  h1: { margin: 0, fontSize: 20, fontWeight: 600 } satisfies CSSProperties,
  subtitle: { margin: "4px 0 0", color: "var(--text-secondary)", fontSize: 13 } satisfies CSSProperties,
  headerRight: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)", fontSize: 12.5 } satisfies CSSProperties,
  filters: { display: "flex", flexWrap: "wrap", gap: 16 } satisfies CSSProperties,
  filter: { display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  select: {
    minWidth: 160,
    padding: "6px 8px",
    background: "var(--bg-elevated, transparent)",
    color: "var(--text-primary)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    fontSize: 13,
  } satisfies CSSProperties,
  notice: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 13,
  } satisfies CSSProperties,
  noticeList: { margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  link: { color: "var(--accent)" } satisfies CSSProperties,
};
