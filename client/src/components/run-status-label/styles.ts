import type { CSSProperties } from "react";

export const s = {
  root: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" },
} satisfies Record<string, CSSProperties>;
