import { MAX_DATA_CHARS } from './findings-payload.js';
import { oneLine, truncate } from './trim.js';

/** Why a blast map is incomplete; same values as the API's `reason`. */
export type BlastReason = 'flag_off' | 'index_failed' | 'index_partial' | 'repo_too_large' | 'no_data';

/** The blast map as the payload builder needs it (structurally a subset of the shared `BlastRadius`). */
export interface BlastInput {
  readonly changed_symbols: readonly { readonly name: string; readonly file: string }[];
  readonly downstream: readonly {
    readonly symbol: string;
    readonly file: string;
    readonly callers: readonly { readonly name: string; readonly file: string; readonly line: number }[];
    readonly total_callers: number;
    readonly endpoints_affected: readonly string[];
    readonly crons_affected: readonly string[];
  }[];
  readonly totals: {
    readonly symbols: number;
    readonly callers: number;
    readonly endpoints: number;
    readonly crons: number;
  };
  readonly degraded: boolean;
  readonly reason: BlastReason | null;
  readonly indexed_sha: string | null;
  readonly limits: { readonly max_callers_per_symbol: number; readonly bfs_depth: number };
}

/** Options of {@link buildBlastPayload}. */
export interface BlastPayloadOptions {
  /** Override of {@link MAX_DATA_CHARS}, for tests. */
  readonly maxChars?: number;
}

/** One changed symbol that has callers, in the server's order. */
export interface BlastSymbolItem {
  readonly symbol: string;
  readonly file: string;
  readonly callers_total: number;
  /** `path:line name`, in the server's order. */
  readonly callers: readonly string[];
  readonly endpoints: readonly string[];
  readonly crons: readonly string[];
}

/** The data block of a `get_blast_radius` result. */
export interface BlastPayload {
  readonly index: { readonly degraded: boolean; readonly reason: BlastReason | null; readonly indexed_sha: string | null };
  readonly totals: BlastInput['totals'];
  readonly limits: BlastInput['limits'];
  readonly symbols: readonly BlastSymbolItem[];
  /** `name (file)` of changed symbols without callers. */
  readonly no_callers: readonly string[];
  readonly has_more: boolean;
  /** True when the lists were cut short by the character budget. */
  readonly truncated_by_budget?: true;
}

/** Longest single path, symbol name or route copied into the payload. */
export const MAX_ITEM_CHARS = 200;
/** Most endpoints (and, separately, crons) listed per symbol. */
export const MAX_LISTED_PER_SYMBOL = 50;
/** Most symbols without callers listed. */
export const MAX_LISTED_NO_CALLERS = 50;

/** Reasons a resync of the index can fix (the UI shows its Resync button for them). */
const RESYNC_REASONS: readonly BlastReason[] = ['index_partial', 'no_data', 'index_failed'];

/**
 * Flattens and shortens one repo-derived string.
 * @param text Raw text.
 * @returns a single-line string of at most {@link MAX_ITEM_CHARS} characters
 */
function clean(text: string): string {
  return truncate(oneLine(text), MAX_ITEM_CHARS);
}

/**
 * Cuts a list to {@link MAX_LISTED_PER_SYMBOL} cleaned items.
 * @param items Raw items.
 * @returns the cleaned prefix
 */
function cleanList(items: readonly string[]): string[] {
  return items.slice(0, MAX_LISTED_PER_SYMBOL).map(clean);
}

/**
 * Builds the compact data block of a blast map: symbols in the server's order (never re-sorted),
 * then symbols without callers. Symbols are added while the serialised payload fits the budget
 * (always keeping the first one so the answer is never empty), then the no-callers list.
 * @param view The map returned by the API.
 * @param options Budget override.
 * @returns the payload
 */
export function buildBlastPayload(view: BlastInput, options: BlastPayloadOptions = {}): BlastPayload {
  const budget = options.maxChars ?? MAX_DATA_CHARS;
  const withCallers = new Set(view.downstream.map((d) => `${d.file}\0${d.symbol}`));
  const noCallers = view.changed_symbols
    .filter((s) => !withCallers.has(`${s.file}\0${s.name}`))
    .map((s) => `${clean(s.name)} (${clean(s.file)})`);
  const symbols: BlastSymbolItem[] = view.downstream.map((d) => ({
    symbol: clean(d.symbol),
    file: clean(d.file),
    callers_total: d.total_callers,
    callers: d.callers.map((c) => `${clean(c.file)}:${c.line} ${clean(c.name)}`),
    endpoints: cleanList(d.endpoints_affected),
    crons: cleanList(d.crons_affected),
  }));

  const assemble = (
    shownSymbols: readonly BlastSymbolItem[],
    shownNoCallers: readonly string[],
    byBudget: boolean,
  ): BlastPayload => ({
    index: { degraded: view.degraded, reason: view.reason, indexed_sha: view.indexed_sha },
    totals: view.totals,
    limits: view.limits,
    symbols: shownSymbols,
    no_callers: shownNoCallers,
    has_more: shownSymbols.length < symbols.length || shownNoCallers.length < noCallers.length,
    ...(byBudget ? { truncated_by_budget: true as const } : {}),
  });

  const fits = (payload: BlastPayload): boolean => JSON.stringify(payload).length <= budget;

  const shownSymbols: BlastSymbolItem[] = [];
  let cut = false;
  for (const item of symbols) {
    shownSymbols.push(item);
    if (shownSymbols.length > 1 && !fits(assemble(shownSymbols, [], true))) {
      shownSymbols.pop();
      cut = true;
      break;
    }
  }

  const shownNoCallers: string[] = [];
  if (!cut) {
    for (const item of noCallers.slice(0, MAX_LISTED_NO_CALLERS)) {
      shownNoCallers.push(item);
      if (!fits(assemble(shownSymbols, shownNoCallers, true))) {
        shownNoCallers.pop();
        cut = true;
        break;
      }
    }
  }
  return assemble(shownSymbols, shownNoCallers, cut);
}

/**
 * Words a count with its noun.
 * @param count The number.
 * @param one Singular noun.
 * @param many Plural noun.
 * @returns for example `1 caller` or `3 callers`
 */
function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Trusted sentence about an incomplete index; built from the enum only.
 * @param degraded True when the API marked the map degraded.
 * @param reason The reason, if any.
 * @returns the sentence, or an empty string for a complete map
 */
function degradedTail(degraded: boolean, reason: BlastReason | null): string {
  if (!degraded) return '';
  switch (reason) {
    case 'index_partial':
      return ' The repo index is partial: callers may be missing.';
    case 'index_failed':
      return ' The repo index failed: this is a best-effort scan.';
    case 'flag_off':
      return ' Repo indexing is switched off on the server: this is a best-effort scan.';
    case 'repo_too_large':
      return ' The repo is too large to index: this is a best-effort scan.';
    case 'no_data':
      return ' The repo has no index yet: this is a best-effort scan.';
    case null:
      return ' The map may be incomplete.';
  }
}

/**
 * Trusted headline: only numbers, the repo, the PR number and the enum-based index status.
 * @param view The map returned by the API.
 * @param ref Repo `owner/name` and PR number.
 * @returns the headline
 */
export function blastHeadline(view: BlastInput, ref: { readonly repo: string; readonly pr: number }): string {
  const t = view.totals;
  const parts = [
    counted(t.symbols, 'changed symbol', 'changed symbols'),
    counted(t.callers, 'caller', 'callers'),
    counted(t.endpoints, 'endpoint', 'endpoints'),
    `${t.crons} cron/jobs`,
  ];
  let tail = '';
  if (t.symbols === 0) tail = ' No changed symbols were found (only non-code files, or files outside the index).';
  else if (view.downstream.length === 0) tail = ' No callers of the changed symbols were found.';
  return `Blast radius of ${ref.repo} PR #${ref.pr}: ${parts.join(' · ')}.${tail}${degradedTail(view.degraded, view.reason)}`;
}

/**
 * Trusted `Next:` line.
 * @param view The map returned by the API.
 * @param where Web UI base URL, repo id and PR number.
 * @returns the hint
 */
export function blastNext(
  view: BlastInput,
  where: { readonly webUrl: string; readonly repoId: string; readonly number: number },
): string {
  const overview = `${where.webUrl}/repos/${where.repoId}/pulls/${where.number}`;
  if (view.degraded && view.reason !== null && RESYNC_REASONS.includes(view.reason)) {
    return `open ${overview}, press Resync next to the index badge, then call get_blast_radius again for a complete map`;
  }
  if (view.degraded && view.reason === 'flag_off') {
    return 'set REPO_INTEL_ENABLED=true for the API and restart it to get an indexed map; the same map is on the PR Overview tab';
  }
  return `the same map is on the PR Overview tab: ${overview}`;
}
