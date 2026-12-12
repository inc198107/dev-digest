import type { EvalCaseSummary } from "@devdigest/shared";
import type { EvalStatusKey } from "@/components/eval-run";

/**
 * @param item A case list row.
 * @returns The status shown in the row: `draft`, the last result's status, or `never_run`
 * (SPEC-05 AC-26).
 */
export function caseStatusKey(item: EvalCaseSummary): EvalStatusKey {
  if (item.status === "draft") return "draft";
  return item.last_result ? item.last_result.status : "never_run";
}

/**
 * @param items The agent's cases.
 * @returns The number of active (runnable) cases (SPEC-05 AC-68).
 */
export function countActive(items: readonly EvalCaseSummary[]): number {
  return items.filter((c) => c.status === "active").length;
}

/**
 * @param params The current query string.
 * @param caseId The case to open, or null to remove the parameter.
 * @returns The query string (without `?`) that keeps every other parameter, selects the Evals
 * tab and sets or removes `case` (SPEC-05 AC-37).
 */
export function withCaseParam(params: URLSearchParams, caseId: string | null): string {
  const next = new URLSearchParams(params.toString());
  next.set("tab", "evals");
  if (caseId) next.set("case", caseId);
  else next.delete("case");
  return next.toString();
}
