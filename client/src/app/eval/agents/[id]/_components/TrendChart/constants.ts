/** Chart size in px; the chart shrinks to its container. */
export const CHART_SIZE = { w: 900, h: 220 } as const;

/** Series colours, one per metric (a legend names each, so colour is never the only cue). */
export const SERIES_COLORS = {
  recall: "var(--accent)",
  precision: "var(--ok)",
  citation: "var(--warn)",
} as const;
