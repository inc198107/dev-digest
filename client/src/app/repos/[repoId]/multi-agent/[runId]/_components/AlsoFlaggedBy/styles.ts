import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 6 },
  label: { fontSize: 11, color: "var(--text-muted)" },
  chip: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 8px",
    borderRadius: 99,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    fontSize: 11,
    cursor: "pointer",
    maxWidth: "100%",
  },
} satisfies Record<string, CSSProperties>;
