import type { CSSProperties } from "react";

/** Styles of the shared eval-run components. */
export const s = {
  status: { whiteSpace: "nowrap" } satisfies CSSProperties,
  kpiRoot: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  /** Three equal columns: six KPI cards make two full rows instead of five plus one stretched card. */
  kpiRow: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 } satisfies CSSProperties,
  kpiCell: { display: "flex", minWidth: 0 } satisfies CSSProperties,
  kpiEmpty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  reviewedLabel: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  dialogBody: { padding: "16px 24px", display: "flex", flexDirection: "column", gap: 10, fontSize: 14 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  progress: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  progressText: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
} as const;
