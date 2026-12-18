import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 12 },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" },
  heading: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" },
  switchRow: { display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-secondary)" },
  empty: { margin: 0, fontSize: 13, color: "var(--text-secondary)" },
  list: { display: "flex", flexDirection: "column", gap: 10 },
} satisfies Record<string, CSSProperties>;
