import type { BlastDegradedReason } from "@devdigest/shared";

/** How many symbol groups start expanded; the rest start collapsed. */
export const DEFAULT_EXPANDED_GROUPS = 3;

/** Characters of the indexed commit sha shown in the summary bar. */
export const SHORT_SHA_LENGTH = 7;

/** Degraded reasons a resync can fix; `flag_off` and `repo_too_large` need configuration instead. */
export const RESYNC_REASONS: Record<BlastDegradedReason, boolean> = {
  index_partial: true,
  no_data: true,
  index_failed: true,
  flag_off: false,
  repo_too_large: false,
};
