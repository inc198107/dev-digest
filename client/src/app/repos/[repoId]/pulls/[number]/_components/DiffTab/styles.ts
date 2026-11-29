import type { CSSProperties } from "react";

export const s = {
  note: {
    margin: "0 0 12px",
    padding: "8px 12px",
    fontSize: 12.5,
    color: "var(--text-muted)",
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 6,
  } as CSSProperties,
  toolbar: { display: "flex", gap: 8, alignItems: "center" } as CSSProperties,
  groups: { display: "flex", flexDirection: "column", gap: 16 } as CSSProperties,
  body: { marginTop: 8 } as CSSProperties,
};
