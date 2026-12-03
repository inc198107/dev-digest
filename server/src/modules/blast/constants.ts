/**
 * Blast-radius literals (domain ring). Literals only, no imports.
 */

/** Value of the `event` field of the one info line written per request. */
export const BLAST_LOG_EVENT = 'blast_radius';

/** Log message when the map came from the persistent repo-intel index. */
export const BLAST_LOG_MESSAGE_INDEX = 'blast radius read from the persistent repo-intel index (no parsing, no LLM)';

/** Log message when the map came from the best-effort clone scan. */
export const BLAST_LOG_MESSAGE_SCAN = 'blast radius from the best-effort clone scan (index unavailable)';

/** Directory names whose files are tests; matched against whole path segments, case-sensitively. */
export const TEST_DIR_SEGMENTS = ['test', 'tests', '__tests__'] as const;

/** File-name pattern of test files: `*.test.*` and `*.spec.*` (also covers `*.it.test.*`). */
export const TEST_FILE_NAME_PATTERN = /\.(test|spec)\.[^./]+$/;

/** Per-route rate limit; the clone scan fallback is expensive. */
export const BLAST_RATE_LIMIT = { max: 60, timeWindow: '1 minute' } as const;
