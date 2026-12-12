/* Sparkline — lightweight inline-SVG trend line (no Recharts; trivial + perf). */
import React from "react";

export function Sparkline({
  data,
  color = "var(--accent)",
  w = 80,
  h = 24,
}: {
  /** `null` values are skipped, not drawn as zero. */
  data: (number | null)[];
  color?: string;
  w?: number;
  h?: number;
}) {
  const points = data.flatMap((v, i) => (v == null ? [] : [{ v, i }]));
  if (!points.length) return null;
  const values = points.map((p) => p.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const lastIndex = Math.max(data.length - 1, 1);
  const pts = points.map((p) => [data.length > 1 ? (p.i / lastIndex) * w : w / 2, h - ((p.v - min) / span) * (h - 4) - 2]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0]!.toFixed(1) + "," + p[1]!.toFixed(1)).join(" ");
  const last = pts[pts.length - 1]!;
  return (
    <svg width={w} height={h} style={{ display: "block", overflow: "visible" }}>
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={2} fill={color} />
    </svg>
  );
}
