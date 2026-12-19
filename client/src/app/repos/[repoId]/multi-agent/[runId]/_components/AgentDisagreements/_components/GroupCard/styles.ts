import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10, padding: 14, border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-elevated)" },
  header: { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8 },
  location: { fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-secondary)", overflowWrap: "anywhere" },
  title: { margin: 0, fontSize: 14, fontWeight: 600, color: "var(--text-primary)", overflowWrap: "anywhere" },
  conflict: { fontSize: 11, fontWeight: 700, color: "var(--accent)" },
  cells: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8 },
} satisfies Record<string, CSSProperties>;
