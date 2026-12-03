import { type Severity, atLeast, compareSeverity } from './severity.js';
import { truncate } from './trim.js';

/** Total serialised size of any data payload, in characters (A18). */
export const MAX_DATA_CHARS = 20_000;
/** Summary cap (A18). */
export const MAX_SUMMARY_CHARS = 400;
/** Finding title cap (A18). */
export const MAX_TITLE_CHARS = 120;
/** Rationale / suggestion cap, detailed format only (A18). */
export const MAX_DETAIL_CHARS = 800;
/** Default page size (D4). */
export const DEFAULT_FINDINGS_LIMIT = 20;
/** Largest page size (D4). */
export const MAX_FINDINGS_LIMIT = 100;

/** A finding as the payload builder needs it (structurally a subset of the shared `FindingRecord`). */
export interface FindingInput {
  readonly severity: Severity;
  readonly category: string;
  readonly title: string;
  readonly file: string;
  readonly start_line: number;
  readonly end_line: number;
  readonly rationale: string;
  readonly suggestion?: string | null;
  readonly confidence: number;
  readonly dismissed_at: string | null;
}

/** A review as the payload builder needs it (structurally a subset of the shared `ReviewRecord`). */
export interface ReviewInput {
  readonly run_id: string | null;
  readonly agent_name?: string | null;
  readonly verdict: string | null;
  readonly score: number | null;
  readonly summary: string | null;
  readonly findings: readonly FindingInput[];
}

/** Options of {@link buildFindingsPayload}. */
export interface FindingsPayloadOptions {
  /** `owner/name` echoed in the payload. */
  readonly repo: string;
  /** PR number echoed in the payload. */
  readonly pr: number;
  readonly format: 'concise' | 'detailed';
  /** Page size, 1..MAX_FINDINGS_LIMIT. */
  readonly limit: number;
  /** Number of (filtered, sorted) findings to skip. */
  readonly offset: number;
  /** Keep only findings at least this severe. */
  readonly minSeverity?: Severity;
  /** Id of a newer, still running run of the same PR/agent, if any (A9). */
  readonly newerRunId?: string;
  /** Override of {@link MAX_DATA_CHARS}, for tests. */
  readonly maxChars?: number;
}

/** One finding in the response. */
export interface FindingItem {
  readonly severity: Severity;
  readonly category: string;
  readonly title: string;
  readonly file: string;
  readonly start_line: number;
  readonly end_line: number;
  /** Detailed format only. */
  readonly rationale?: string;
  /** Detailed format only; null when the finding has no suggestion. */
  readonly suggestion?: string | null;
  /** Detailed format only, rounded to 0.01. */
  readonly confidence?: number;
}

/** The compact payload shared by `get_findings` and a finished `run_agent_on_pr`. */
export interface FindingsPayload {
  readonly run_id: string | null;
  readonly repo: string;
  readonly pr: number;
  readonly agent: string | null;
  readonly status: 'done';
  readonly verdict: string | null;
  readonly score: number | null;
  readonly summary: string | null;
  /** Counts of non-dismissed findings BEFORE the `min_severity` filter. */
  readonly counts_by_severity: Readonly<Record<Severity, number>>;
  readonly findings: readonly FindingItem[];
  readonly has_more: boolean;
  /** Offset to pass for the next page; null when there is none. */
  readonly next_offset: number | null;
  /** True when the page was cut short by the character budget rather than by `limit`. */
  readonly truncated_by_budget?: true;
  readonly newer_run_id?: string;
}

/**
 * Converts one finding to its response shape.
 * @param f The finding.
 * @param format Concise or detailed.
 * @returns the item
 */
function toItem(f: FindingInput, format: 'concise' | 'detailed'): FindingItem {
  const base = {
    severity: f.severity,
    category: f.category,
    title: truncate(f.title, MAX_TITLE_CHARS),
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
  };
  if (format === 'concise') return base;
  return {
    ...base,
    rationale: truncate(f.rationale, MAX_DETAIL_CHARS),
    suggestion: f.suggestion ? truncate(f.suggestion, MAX_DETAIL_CHARS) : null,
    confidence: Math.round(f.confidence * 100) / 100,
  };
}

/**
 * Orders findings by severity, then file, then start line (plain code-unit comparison for
 * determinism); ties keep their input order.
 * @param a First finding.
 * @param b Second finding.
 * @returns comparator result
 */
function compareFindings(a: FindingInput, b: FindingInput): number {
  const bySeverity = compareSeverity(a.severity, b.severity);
  if (bySeverity !== 0) return bySeverity;
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return a.start_line - b.start_line;
}

/**
 * Builds the compact findings payload of a finished review: drops dismissed findings, counts
 * severities, applies `min_severity`, sorts, paginates and cuts the page so the serialised
 * payload fits the character budget (always keeping at least one item so a client that follows
 * `next_offset` always makes progress).
 * @param review The finished review.
 * @param options Addressing, format, filters and page.
 * @returns the payload
 */
export function buildFindingsPayload(review: ReviewInput, options: FindingsPayloadOptions): FindingsPayload {
  const live = review.findings.filter((f) => f.dismissed_at === null);
  const counts: Record<Severity, number> = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of live) counts[f.severity] += 1;

  const matching = live.filter((f) => atLeast(f.severity, options.minSeverity)).sort(compareFindings);
  const page = matching.slice(options.offset, options.offset + options.limit);
  const budget = options.maxChars ?? MAX_DATA_CHARS;

  const assemble = (items: readonly FindingItem[], byBudget: boolean): FindingsPayload => {
    const consumed = options.offset + items.length;
    const hasMore = consumed < matching.length;
    return {
      run_id: review.run_id,
      repo: options.repo,
      pr: options.pr,
      agent: review.agent_name ?? null,
      status: 'done',
      verdict: review.verdict,
      score: review.score,
      summary: review.summary === null ? null : truncate(review.summary, MAX_SUMMARY_CHARS),
      counts_by_severity: counts,
      findings: items,
      has_more: hasMore,
      next_offset: hasMore ? consumed : null,
      ...(byBudget ? { truncated_by_budget: true as const } : {}),
      ...(options.newerRunId === undefined ? {} : { newer_run_id: options.newerRunId }),
    };
  };

  const items: FindingItem[] = [];
  let cut = false;
  for (const f of page) {
    items.push(toItem(f, options.format));
    if (items.length > 1 && JSON.stringify(assemble(items, false)).length > budget) {
      items.pop();
      cut = true;
      break;
    }
  }
  return assemble(items, cut);
}
