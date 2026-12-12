/* LineChart — multi-series line chart on Recharts. */
import React from "react";
import {
  LineChart as RLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";

export interface ChartSeries {
  name: string;
  color: string;
  /** `null` is a gap in the line, never a zero. */
  data: (number | null)[];
}

/** A labelled glyph drawn above the chart at a data index. */
export interface ChartMarker {
  index: number;
  label: string;
}

const MARGIN = { top: 14, right: 14, bottom: 8, left: -10 };
const Y_AXIS_WIDTH = 38;

/**
 * @param data one series
 * @returns true when the series has at most one real point, so the line alone would draw nothing
 */
function isSinglePoint(data: (number | null)[]): boolean {
  return data.filter((v) => v != null).length <= 1;
}

/**
 * @param v a y-axis tick value
 * @returns one decimal when that is exact ("0.6", "1.0"), two otherwise ("0.75"), so quarter ticks
 *   of a 0..1 axis are not rounded into wrong labels ("0.8", "0.3")
 */
export function formatYTick(v: number): string {
  return v.toFixed(Number.isInteger(Math.round(v * 1000) / 100) ? 1 : 2);
}

/**
 * @param index marker data index
 * @param n number of points on the x axis
 * @returns horizontal position of the marker as a fraction of the plot width
 */
function markerFraction(index: number, n: number): number {
  return n > 1 ? index / (n - 1) : 0;
}

export function LineChart({
  series,
  w = 620,
  h = 200,
  yMin = 0.6,
  yMax = 1.0,
  markers,
  ariaLabel,
}: {
  series: ChartSeries[];
  w?: number;
  h?: number;
  yMin?: number;
  yMax?: number;
  markers?: ChartMarker[];
  ariaLabel?: string;
}) {
  const n = series[0]?.data.length ?? 0;
  const rows = Array.from({ length: n }, (_, i) => {
    const row: Record<string, number | null> = { i };
    series.forEach((s) => {
      row[s.name] = s.data[i] ?? null;
    });
    return row;
  });
  return (
    <div
      role={ariaLabel ? "group" : undefined}
      aria-label={ariaLabel}
      style={{ position: "relative", width: "100%", maxWidth: w, height: h }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RLineChart data={rows} margin={MARGIN}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="i" hide />
          <YAxis
            domain={[yMin, yMax]}
            tick={{ fontSize: 12, fill: "var(--text-muted)" }}
            tickFormatter={formatYTick}
            axisLine={false}
            tickLine={false}
            width={Y_AXIS_WIDTH}
          />
          {series.map((s) => (
            <Line
              key={s.name}
              type="monotone"
              dataKey={s.name}
              stroke={s.color}
              strokeWidth={2}
              dot={isSinglePoint(s.data) ? { r: 3, fill: s.color, stroke: s.color } : false}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </RLineChart>
      </ResponsiveContainer>
      {markers && markers.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: MARGIN.top,
            bottom: MARGIN.bottom,
            left: Y_AXIS_WIDTH + MARGIN.left,
            right: MARGIN.right,
            pointerEvents: "none",
          }}
        >
          {markers.map((m) => (
            <span
              key={`${m.index}:${m.label}`}
              role="img"
              aria-label={m.label}
              title={m.label}
              style={{
                position: "absolute",
                top: 0,
                left: `${markerFraction(m.index, n) * 100}%`,
                transform: "translateX(-50%)",
                color: "var(--warn)",
                fontSize: 12,
                lineHeight: 1,
                pointerEvents: "auto",
              }}
            >
              ◆
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
