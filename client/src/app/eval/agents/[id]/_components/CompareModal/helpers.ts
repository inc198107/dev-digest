import type { EvalCompare, EvalCompareMetrics, EvalConfigSnapshot } from "@devdigest/shared";
import { formatCost, formatPp, formatRatio } from "@/components/eval-run";
import { collapseUnchanged, lineDiff, type DiffRow } from "@/lib/line-diff";

/** Which metric set the table shows (SPEC-05 AC-118). */
export type MetricsMode = "mechanical" | "reviewed";

/** Lines of unchanged prompt kept around each change in the diff. */
export const DIFF_CONTEXT = 2;

/**
 * @param compare The server's comparison.
 * @param mode Mechanical (default) or reviewed.
 * @returns The matching metrics block.
 */
export function metricsOf(compare: EvalCompare, mode: MetricsMode): EvalCompareMetrics {
  return compare[mode];
}

/** Below this many dollars four decimals round to "$0.0000", so the amount gets six. */
const SUB_CENT_FRACTION = 0.0001;

/**
 * @param usd A cost delta in dollars.
 * @returns The signed amount ("+$0.02", "-$0.0100", "-$0.000035", "$0.00"), or null when unknown.
 */
export function formatCostDelta(usd: number | null | undefined): string | null {
  if (usd == null || Number.isNaN(usd)) return null;
  const magnitude = Math.abs(usd);
  const abs =
    magnitude > 0 && magnitude < SUB_CENT_FRACTION ? `$${magnitude.toFixed(6)}` : formatCost(magnitude);
  if (abs == null || usd === 0) return abs;
  return `${usd > 0 ? "+" : "-"}${abs}`;
}

/**
 * @param ratio A 0..1 value or null.
 * @returns The percentage, or null.
 */
export function ratioText(ratio: number | null): string | null {
  return formatRatio(ratio);
}

/**
 * @param pp A delta in percentage points or null.
 * @returns The signed number text, or null.
 */
export function ppText(pp: number | null): string | null {
  return formatPp(pp);
}

/**
 * @param old The old run's frozen configuration.
 * @param next The new run's frozen configuration.
 * @returns The collapsed line diff of the two system prompts, or null when they are identical.
 */
export function promptDiff(old: EvalConfigSnapshot, next: EvalConfigSnapshot): DiffRow[] | null {
  if (old.system_prompt === next.system_prompt) return null;
  return collapseUnchanged(lineDiff(old.system_prompt, next.system_prompt), DIFF_CONTEXT);
}

/**
 * @param name A skill name reported as changed by the server.
 * @param old The old snapshot.
 * @param next The new snapshot.
 * @returns The skill's version on each side, undefined where it is absent.
 */
export function skillVersions(
  name: string,
  old: EvalConfigSnapshot,
  next: EvalConfigSnapshot,
): { old: number | undefined; new: number | undefined } {
  return {
    old: old.skills.find((k) => k.name === name)?.version,
    new: next.skills.find((k) => k.name === name)?.version,
  };
}
