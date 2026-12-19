import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 6, minWidth: 0, padding: 10, border: "1px solid var(--border)", borderRadius: 8 },
  muted: { fontSize: 12, color: "var(--text-secondary)" },
  severity: { fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-secondary)" },
  title: { fontSize: 13, fontWeight: 600, color: "var(--text-primary)", overflowWrap: "anywhere" },
  toggle: { alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "var(--accent)", fontSize: 12, cursor: "pointer" },
  rationale: { margin: 0, fontSize: 12, color: "var(--text-secondary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
