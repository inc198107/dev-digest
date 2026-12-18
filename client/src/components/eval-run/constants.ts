import type { IconName } from "@devdigest/ui";

/** Every status the label can show: case outcomes, the case list extras and run statuses. */
export type EvalStatusKey =
  | "passed"
  | "failed"
  | "error"
  | "draft"
  | "never_run"
  | "not_executed"
  | "running"
  | "done"
  | "cancelled"
  | "interrupted";

/** Whether a status belongs to a case or to a run ("failed" exists in both). */
export type EvalStatusScope = "case" | "run";

/** Look of one status: icon, colours and the message key under `eval.common.status`. */
export interface StatusVisual {
  icon: IconName;
  color: string;
  bg: string;
  messageKey: string;
}

/** Visual of each status (SPEC-05 AC-145: an icon always goes with the text). */
export const STATUS_VISUAL: Record<EvalStatusKey, StatusVisual> = {
  passed: { icon: "CheckCircle", color: "var(--ok)", bg: "var(--ok-bg)", messageKey: "passed" },
  failed: { icon: "XCircle", color: "var(--crit)", bg: "var(--crit-bg)", messageKey: "failed" },
  error: { icon: "AlertTriangle", color: "var(--warn)", bg: "var(--warn-bg)", messageKey: "error" },
  draft: { icon: "Edit", color: "var(--text-secondary)", bg: "var(--bg-hover)", messageKey: "draft" },
  never_run: { icon: "Slash", color: "var(--text-muted)", bg: "var(--bg-hover)", messageKey: "neverRun" },
  not_executed: { icon: "Slash", color: "var(--text-muted)", bg: "var(--bg-hover)", messageKey: "notExecuted" },
  running: { icon: "RefreshCw", color: "var(--accent-text)", bg: "var(--accent-bg)", messageKey: "running" },
  done: { icon: "CheckCircle", color: "var(--ok)", bg: "var(--ok-bg)", messageKey: "done" },
  cancelled: { icon: "Slash", color: "var(--text-muted)", bg: "var(--bg-hover)", messageKey: "cancelled" },
  interrupted: { icon: "AlertOctagon", color: "var(--warn)", bg: "var(--warn-bg)", messageKey: "interrupted" },
};

/** Message key of a run that ended with status `failed`. */
export const RUN_FAILED_KEY = "runFailed";
