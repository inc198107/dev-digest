import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";

/** Badge colours per confidence level (CSS variables only). */
export const CONFIDENCE_COLORS: Record<IntentConfidence, { color: string; bg: string }> = {
  low: { color: "var(--crit)", bg: "var(--crit-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  high: { color: "var(--ok)", bg: "var(--ok-bg)" },
};

/** Source statuses that mean the source did not (fully) reach the classifier; styled as warnings. */
export const WARNING_SOURCE_STATUSES: Record<IntentSourceStatus, boolean> = {
  used: false,
  truncated: false,
  unavailable: true,
  blocked: true,
  skipped: false,
};
