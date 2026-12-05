import type { BriefBlastView, BriefIntentView, PrBriefRecordView, PrBriefStateView } from '../application/ports.js';
import { MAX_DATA_CHARS } from './findings-payload.js';
import { truncate } from './trim.js';

/** Options of {@link buildBriefPayload}. */
export interface BriefPayloadOptions {
  /** Override of {@link MAX_DATA_CHARS}, for tests. */
  readonly maxChars?: number;
}

/** The stored brief as it appears in the data block (every record field; the blast map reduced, AC-110). */
export interface BriefPayloadRecord {
  readonly pr_id: string;
  readonly head_sha: string;
  readonly stale: boolean;
  readonly generated_at: string;
  readonly model: string;
  readonly tokens_in: number;
  readonly tokens_out: number;
  readonly cost_usd: number | null;
  readonly missing: readonly string[];
  readonly dropped: { readonly risks: number; readonly review_focus: number };
  readonly summary: string;
  readonly intent: BriefIntentView | null;
  readonly blast: BriefBlastView | null;
  readonly risks: PrBriefRecordView['brief']['risks']['risks'];
  readonly review_focus: PrBriefRecordView['brief']['review_focus'];
  /** Related earlier PRs, passed through unchanged (always empty today). */
  readonly history: PrBriefRecordView['brief']['history'];
}

/** The data block of a `get_pr_brief` result. */
export interface BriefPayload {
  readonly generating: boolean;
  /** Null when no brief is stored. */
  readonly brief: BriefPayloadRecord | null;
  /** True when long strings or list tails were cut by the character budget. */
  readonly truncated_by_budget?: true;
}

/** Longest string kept before any budget pressure. */
const ROOMY_STRING_CHARS = 4_000;
/** Per-string caps tried in turn when the payload does not fit. */
const STRING_CAPS: readonly number[] = [ROOMY_STRING_CHARS, 1_500, 600, 250, 100, 40];
/** List lengths tried (at the tightest string cap) once shortening strings is not enough. */
const LIST_LIMITS: readonly number[] = [12, 8, 4, 2, 1, 0];

/** Where a brief's data lives in the Overview tab, used by {@link briefNext}. */
export interface BriefWhere {
  readonly webUrl: string;
  readonly repoId: string;
  readonly number: number;
}

/**
 * Builds the data block: all record fields, with the blast snapshot cut to `summary`,
 * `degraded` and `reason`. Over budget, strings are shortened tier by tier, then list tails are
 * cut; no field is ever dropped and the flag is set whenever something was cut.
 * @param state The state returned by the API.
 * @param options Budget override.
 * @returns the payload
 */
export function buildBriefPayload(state: PrBriefStateView, options: BriefPayloadOptions = {}): BriefPayload {
  const budget = options.maxChars ?? MAX_DATA_CHARS;
  const record = state.brief;
  if (record === null) return { generating: state.generating, brief: null };

  const assemble = (cap: number, listLimit: number): BriefPayload => {
    let cut = false;
    const str = (text: string): string => {
      const out = truncate(text, cap);
      if (out !== text) cut = true;
      return out;
    };
    const list = <T>(items: readonly T[], map: (item: T) => T): T[] => {
      if (items.length > listLimit) cut = true;
      return items.slice(0, listLimit).map(map);
    };
    const strings = (items: readonly string[]): string[] => list(items, str);
    const intent = record.brief.intent;
    const blast = record.brief.blast;
    const shaped: BriefPayloadRecord = {
      pr_id: record.pr_id,
      head_sha: record.head_sha,
      stale: record.stale,
      generated_at: record.generated_at,
      model: str(record.model),
      tokens_in: record.tokens_in,
      tokens_out: record.tokens_out,
      cost_usd: record.cost_usd,
      missing: strings(record.missing),
      dropped: record.dropped,
      summary: str(record.brief.summary),
      intent:
        intent === null
          ? null
          : { intent: str(intent.intent), in_scope: strings(intent.in_scope), out_of_scope: strings(intent.out_of_scope) },
      blast: blast === null ? null : { summary: str(blast.summary), degraded: blast.degraded, reason: blast.reason },
      risks: list(record.brief.risks.risks, (r) => ({
        kind: str(r.kind),
        title: str(r.title),
        explanation: str(r.explanation),
        severity: r.severity,
        file_refs: strings(r.file_refs),
      })),
      review_focus: list(record.brief.review_focus, (f) => ({ file: str(f.file), line: f.line, reason: str(f.reason) })),
      history: record.brief.history,
    };
    return { generating: state.generating, brief: shaped, ...(cut ? { truncated_by_budget: true as const } : {}) };
  };

  const fits = (payload: BriefPayload): boolean => JSON.stringify(payload).length <= budget;
  const unlimited = Number.MAX_SAFE_INTEGER;
  for (const cap of STRING_CAPS) {
    const payload = assemble(cap, unlimited);
    if (fits(payload)) return payload;
  }
  const tightest = STRING_CAPS[STRING_CAPS.length - 1] ?? 40;
  for (const limit of LIST_LIMITS) {
    const payload = assemble(tightest, limit);
    if (fits(payload)) return payload;
  }
  return assemble(tightest, 0);
}

/**
 * Words a count with its noun.
 * @param count The number.
 * @param one Singular noun.
 * @param many Plural noun.
 * @returns for example `1 risk` or `3 risks`
 */
function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Trusted headline, built from numbers and flags only.
 * @param state The state returned by the API.
 * @param ref Repo `owner/name` and PR number.
 * @returns the headline
 */
export function briefHeadline(state: PrBriefStateView, ref: { readonly repo: string; readonly pr: number }): string {
  const record = state.brief;
  if (record === null) {
    return state.generating
      ? `The PR brief of ${ref.repo} PR #${ref.pr} is being generated.`
      : `No PR brief is stored for ${ref.repo} PR #${ref.pr} yet.`;
  }
  const risks = counted(record.brief.risks.risks.length, 'risk', 'risks');
  const focus = counted(record.brief.review_focus.length, 'review focus item', 'review focus items');
  const outdated = record.stale ? ' The brief is outdated: the PR has new commits since it was generated.' : '';
  const generating = state.generating ? ' A new brief is being generated.' : '';
  return `PR brief of ${ref.repo} PR #${ref.pr}: ${risks} · ${focus}.${outdated}${generating}`;
}

/**
 * Trusted `Next:` line.
 * @param state The state returned by the API.
 * @param where Web UI base URL, repo id and PR number.
 * @returns the hint
 */
export function briefNext(state: PrBriefStateView, where: BriefWhere): string {
  const overview = `${where.webUrl}/repos/${where.repoId}/pulls/${where.number}`;
  const again = 'call get_pr_brief again in about a minute';
  if (state.brief === null) {
    const base = `no brief exists yet: open ${overview} and press Generate brief on the Overview tab`;
    return state.generating ? `${base}, or ${again}` : base;
  }
  const blast = 'call get_blast_radius for the full blast map';
  return state.generating ? `${blast}; ${again} for the new brief` : blast;
}
