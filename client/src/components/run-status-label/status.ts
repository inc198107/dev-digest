import type { MultiAgentColumnStatus } from "@devdigest/shared";

/** Icon names of the kit used for run statuses. */
export type StatusIconName = "Clock" | "RefreshCw" | "CheckCircle" | "XCircle" | "Slash";

/** How one run status is shown: an icon plus the text from `runs.status.*`. */
export interface StatusView {
  icon: StatusIconName;
  /** Message key inside the `runs` namespace. */
  labelKey: `status.${MultiAgentColumnStatus}`;
  /** Whether the icon spins. */
  spin: boolean;
}

const STATUS_VIEW: Record<MultiAgentColumnStatus, StatusView> = {
  queued: { icon: "Clock", labelKey: "status.queued", spin: false },
  running: { icon: "RefreshCw", labelKey: "status.running", spin: true },
  done: { icon: "CheckCircle", labelKey: "status.done", spin: false },
  failed: { icon: "XCircle", labelKey: "status.failed", spin: false },
  cancelled: { icon: "Slash", labelKey: "status.cancelled", spin: false },
};

/**
 * Icon and label key of a run status (SPEC-06 AC-99, AC-141).
 * @param status - status of one agent run
 */
export function statusView(status: MultiAgentColumnStatus): StatusView {
  return STATUS_VIEW[status];
}
