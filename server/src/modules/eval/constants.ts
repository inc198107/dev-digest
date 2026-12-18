/** Maximum number of cases one eval run may include (SPEC-05 AC-54). */
export const EVAL_MAX_CASES_PER_RUN = 50;

/** Per-route rate limit of the run-start route (SPEC-05 AC-66). */
export const EVAL_RUN_START_RATE_LIMIT = { max: 5, timeWindow: '1 minute' } as const;

/** Number of most recent runs shown in the dashboard's recent-runs list. */
export const EVAL_RECENT_RUNS = 6;
