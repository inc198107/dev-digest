import type { CSSProperties } from "react";

/** Co-located styles for the agent Evals tab. */
export const s = {
  wrap: { maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  titleBox: { display: "flex", flexDirection: "column", gap: 2, marginRight: "auto" } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  link: { fontSize: 13, color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Run-all button with its blocked reason underneath, so the hint never widens the header row. */
  runAction: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  notFound: {
    padding: "8px 12px",
    borderRadius: 7,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    color: "var(--warn)",
    fontSize: 13,
  } satisfies CSSProperties,
  listHeading: { fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  state: { fontSize: 13, color: "var(--text-muted)", padding: "16px 0" } satisfies CSSProperties,
  errorBox: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
