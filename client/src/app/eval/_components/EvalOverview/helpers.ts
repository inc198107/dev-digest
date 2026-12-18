import type { EvalRunRecord } from "@devdigest/shared";
import { RECENT_RUNS_LIMIT } from "./constants";

/** Cases of a run that got a scored result, and how many of them passed (SPEC-05 AC-33). */
export interface PassCounts {
  passed: number;
  scored: number;
}

/**
 * @param metrics Metrics of a run (only the case counters are read).
 * @param metrics.cases_passed Cases that passed.
 * @param metrics.cases_failed Cases that failed.
 * @returns "p / s": s counts passed and failed cases, errors are shown separately (AC-33).
 */
export function passCounts(metrics: { cases_passed: number; cases_failed: number }): PassCounts {
  return { passed: metrics.cases_passed, scored: metrics.cases_passed + metrics.cases_failed };
}

/**
 * @param runs Runs in response order (newest first).
 * @param limit Maximum number of runs.
 * @returns The first `limit` runs, newest first (AC-128).
 */
export function recentRuns(runs: EvalRunRecord[], limit: number = RECENT_RUNS_LIMIT): EvalRunRecord[] {
  return [...runs].sort((a, b) => b.ran_at.localeCompare(a.ran_at)).slice(0, limit);
}

/**
 * @param iso An ISO timestamp.
 * @param withTime Include the time of day.
 * @returns A short readable date ("Dec 5", "Dec 5, 14:30"); the input itself when it is not a date.
 */
export function formatWhen(iso: string, withTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = withTime
    ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }
    : { month: "short", day: "numeric" };
  return d.toLocaleString("en-US", opts);
}
