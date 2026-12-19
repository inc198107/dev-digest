import type { CiRun } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Icon shown next to each display status (the status text is always shown too). */
export const STATUS_ICON: Record<DisplayStatusKey, IconName> = {
  running: "Clock",
  completed: "CheckCircle",
  failed: "XCircle",
  unverified: "AlertTriangle",
};

/** Icon shown next to each verdict (the verdict text is always shown too). */
export const VERDICT_ICON: Record<NonNullable<CiRun["verdict"]>, IconName> = {
  APPROVE: "CheckCircle",
  COMMENT: "Info",
  REQUEST_CHANGES: "AlertTriangle",
};

/** The four statuses a CI run is displayed with (mirrors the server status table). */
export type DisplayStatusKey = "running" | "completed" | "failed" | "unverified";

/** Display status of a run plus the reason shown under Failed and Unverified. */
export interface DisplayStatus {
  key: DisplayStatusKey;
  reason: string | null;
}

/**
 * Maps a stored run to its display status: Unverified when `verification` is `unverified`;
 * otherwise Running for `running`, Failed for `failed`, Completed for `succeeded`/`no_findings`.
 * Same table as the server-side status filter.
 * @param run The CI run.
 * @returns The status key, and the reason for Failed and Unverified runs.
 */
export function displayStatus(run: Pick<CiRun, "status" | "verification" | "reason">): DisplayStatus {
  if (run.verification === "unverified") return { key: "unverified", reason: run.reason };
  if (run.status === "running") return { key: "running", reason: null };
  if (run.status === "failed") return { key: "failed", reason: run.reason };
  return { key: "completed", reason: null };
}
