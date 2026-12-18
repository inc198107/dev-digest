import type { CSSProperties } from "react";

export const s = {
  root: { display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 },
  dot: { width: 10, height: 10, borderRadius: 99, flexShrink: 0 },
  name: { fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
} satisfies Record<string, CSSProperties>;
