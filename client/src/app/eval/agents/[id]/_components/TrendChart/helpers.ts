import type { ComponentProps } from "react";
import type { ChartSeries, LineChart } from "@devdigest/ui";
import type { EvalTrendPoint } from "@devdigest/shared";

/** A chart marker; the kit barrel does not export the type, so it is read off the component. */
type ChartMarker = NonNullable<ComponentProps<typeof LineChart>["markers"]>[number];

/**
 * @param trend The trend points in any order.
 * @returns A copy in chronological order (oldest first, SPEC-05 AC-131).
 */
export function chronological(trend: EvalTrendPoint[]): EvalTrendPoint[] {
  return [...trend].sort((a, b) => a.ran_at.localeCompare(b.ran_at));
}

/**
 * @param points Chronological trend points.
 * @param names Series names: recall, precision, citation accuracy.
 * @param colors Series colours in the same order.
 * @returns Three series; a null metric stays null so the chart draws a gap (never a zero).
 */
export function buildSeries(
  points: EvalTrendPoint[],
  names: [string, string, string],
  colors: [string, string, string],
): ChartSeries[] {
  return [
    { name: names[0], color: colors[0], data: points.map((p) => p.recall) },
    { name: names[1], color: colors[1], data: points.map((p) => p.precision) },
    { name: names[2], color: colors[2], data: points.map((p) => p.citation_accuracy) },
  ];
}

/**
 * @param points Chronological trend points.
 * @param label The accessible label of a marker.
 * @returns One marker for every point whose dataset differs from the previous point (SPEC-05 AC-132).
 */
export function datasetMarkers(points: EvalTrendPoint[], label: string): ChartMarker[] {
  return points.flatMap((p, index) => (p.dataset_changed ? [{ index, label }] : []));
}
