import type { CSSProperties } from "react";

export const s = {
  header: {
    position: "sticky",
    top: 0,
    zIndex: 5,
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "8px 12px",
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-primary)",
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    cursor: "pointer",
    textAlign: "left",
  } as CSSProperties,
  count: { fontWeight: 400, color: "var(--text-muted)" } as CSSProperties,
  findingsCount: { fontWeight: 600, color: "var(--accent)" } as CSSProperties,
};
