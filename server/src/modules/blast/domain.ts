import type { BlastDegradedReason, BlastRadius, BlastTotals, DownstreamImpact } from '@devdigest/shared';
import { TEST_DIR_SEGMENTS, TEST_FILE_NAME_PATTERN } from './constants.js';

/**
 * Blast-radius rules (domain ring): pure functions, no I/O, clock or environment.
 * Strings are compared without a locale so the order is deterministic.
 */

/** Why an index read is incomplete; same values as the repo-intel facade's degraded reasons. */
export type BlastReadReason = BlastDegradedReason;

/** A changed file's symbol as read from the index. */
export interface BlastIndexSymbol {
  readonly file: string;
  readonly name: string;
  readonly kind: string;
  /** Callers before the per-symbol cap. */
  readonly totalCallers: number;
}

/** One caller of a changed symbol, flat. */
export interface BlastIndexCaller {
  /** File of the calling function. */
  readonly file: string;
  /** Name of the calling function. */
  readonly symbol: string;
  /** Changed symbol that is called. */
  readonly viaSymbol: string;
  /** Declaring (changed) file of `viaSymbol`. */
  readonly viaFile: string;
  readonly line: number;
  /** PageRank of the caller's file; 0 on the scan path. */
  readonly rank: number;
}

/** Endpoints and cron jobs declared in one file. */
export interface BlastFileFacts {
  readonly endpoints: readonly string[];
  readonly crons: readonly string[];
}

/** Limits the facade applied to the read. */
export interface BlastIndexLimits {
  readonly maxCallersPerSymbol: number;
  readonly bfsDepth: number;
}

/** What one facade call returns; mirrors the repo-intel `BlastResult` with readonly arrays. */
export interface BlastIndexRead {
  readonly changedSymbols: readonly BlastIndexSymbol[];
  readonly callers: readonly BlastIndexCaller[];
  readonly impactedEndpoints: readonly string[];
  readonly factsByFile?: Readonly<Record<string, BlastFileFacts>> | undefined;
  /** Reverse import edges (file to files importing it) for hops 2..bfsDepth. */
  readonly importersByFile?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly source: 'index' | 'scan';
  /** Commit the index was built from; absent on the scan path. */
  readonly indexedSha?: string | undefined;
  readonly limits: BlastIndexLimits;
  readonly degraded?: boolean | undefined;
  readonly reason?: BlastReadReason | undefined;
}

/**
 * Tells whether a repo-relative path is a test file: it sits under a `test`, `tests` or
 * `__tests__` directory, or its file name matches `*.test.*` / `*.spec.*` (so `*.it.test.ts` too).
 * Whole segments only, so `src/latest.ts` and `src/contest/x.ts` are not tests.
 * @param path Repo-relative path, `/` or `\` separated.
 * @returns True for a test file.
 */
export function isTestPath(path: string): boolean {
  const segments = path.split(/[\\/]/);
  const name = segments[segments.length - 1] ?? '';
  const dirs = segments.slice(0, -1);
  if (dirs.some((d) => (TEST_DIR_SEGMENTS as readonly string[]).includes(d))) return true;
  return TEST_FILE_NAME_PATTERN.test(name);
}

/**
 * @param a First string.
 * @param b Second string.
 * @returns Negative, zero or positive by code-unit order.
 */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * @param a First caller.
 * @param b Second caller.
 * @returns Order: rank desc, file asc, line asc.
 */
function byRankFileLine(a: BlastIndexCaller, b: BlastIndexCaller): number {
  return b.rank - a.rank || cmp(a.file, b.file) || a.line - b.line;
}

/**
 * Walks the reverse import edges from the caller files, one hop per level.
 * @param start Files of the callers (hop 1).
 * @param importersByFile File to the files importing it.
 * @param bfsDepth Total hops including the first; below 1 behaves as 1.
 * @returns Unique reachable files, start files first; sorted within each hop.
 */
export function reachableFiles(
  start: readonly string[],
  importersByFile: Readonly<Record<string, readonly string[]>> | undefined,
  bfsDepth: number,
): string[] {
  const seen = new Set<string>();
  let frontier = [...new Set(start)].sort(cmp);
  const out: string[] = [];
  for (const f of frontier) {
    seen.add(f);
    out.push(f);
  }
  for (let hop = 2; hop <= bfsDepth && frontier.length > 0; hop++) {
    const next = new Set<string>();
    for (const f of frontier) {
      for (const importer of importersByFile?.[f] ?? []) {
        if (!seen.has(importer)) next.add(importer);
      }
    }
    frontier = [...next].sort(cmp);
    for (const f of frontier) {
      seen.add(f);
      out.push(f);
    }
  }
  return out;
}

/**
 * @param n Count.
 * @param one Singular noun.
 * @param many Plural noun.
 * @returns "N noun" with the right number form.
 */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Builds the one-line summary from numbers only.
 * @param totals Aggregate counts of the map.
 * @returns For example `2 changed symbols · 3 callers · 3 endpoints · 0 cron/jobs`.
 */
export function formatBlastSummary(totals: BlastTotals): string {
  return [
    count(totals.symbols, 'changed symbol', 'changed symbols'),
    count(totals.callers, 'caller', 'callers'),
    count(totals.endpoints, 'endpoint', 'endpoints'),
    `${totals.crons} cron/jobs`,
  ].join(' · ');
}

/**
 * Groups the flat caller list per changed symbol and attaches endpoints and cron jobs.
 * Facts of test files are not attributed (at any hop); test callers stay in the caller list.
 * @param read The flat facade result; limits arrive in it.
 * @returns The contract shape; groups without callers are left out of `downstream`.
 */
export function toBlastRadius(read: BlastIndexRead): BlastRadius {
  const symbols = [...read.changedSymbols].sort((a, b) => cmp(a.file, b.file) || cmp(a.name, b.name));
  const declared = new Map(symbols.map((s) => [`${s.file}\0${s.name}`, s.totalCallers]));

  const groups = new Map<string, BlastIndexCaller[]>();
  for (const c of read.callers) {
    if (c.file === c.viaFile) continue;
    const key = `${c.viaFile}\0${c.viaSymbol}`;
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }

  const cap = read.limits.maxCallersPerSymbol;
  const downstream: DownstreamImpact[] = [];
  const allEndpoints = new Set<string>();
  const allCrons = new Set<string>();

  for (const list of groups.values()) {
    const first = list[0];
    if (!first) continue;
    const best = new Map<string, BlastIndexCaller>();
    for (const c of list) {
      const key = `${c.file}\0${c.symbol}`;
      const prev = best.get(key);
      if (!prev || c.line < prev.line) best.set(key, c);
    }
    const sorted = [...best.values()].sort(byRankFileLine);
    const shown = sorted.slice(0, cap);

    const files = reachableFiles(
      shown.map((c) => c.file),
      read.importersByFile,
      read.limits.bfsDepth,
    );
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const f of files) {
      if (isTestPath(f)) continue;
      const facts = read.factsByFile?.[f];
      for (const e of facts?.endpoints ?? []) endpoints.add(e);
      for (const c of facts?.crons ?? []) crons.add(c);
    }
    for (const e of endpoints) allEndpoints.add(e);
    for (const c of crons) allCrons.add(c);

    downstream.push({
      symbol: first.viaSymbol,
      file: first.viaFile,
      callers: shown.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
      total_callers: Math.max(declared.get(`${first.viaFile}\0${first.viaSymbol}`) ?? 0, sorted.length),
      endpoints_affected: [...endpoints].sort(cmp),
      crons_affected: [...crons].sort(cmp),
    });
  }

  const rankOf = new Map<DownstreamImpact, number>();
  for (const d of downstream) {
    const best = (groups.get(`${d.file}\0${d.symbol}`) ?? [])
      .filter((c) => d.callers.some((s) => s.file === c.file && s.name === c.symbol && s.line === c.line))
      .reduce((m, c) => Math.max(m, c.rank), 0);
    rankOf.set(d, best);
  }
  downstream.sort(
    (a, b) =>
      (rankOf.get(b) ?? 0) - (rankOf.get(a) ?? 0) ||
      b.total_callers - a.total_callers ||
      cmp(a.file, b.file) ||
      cmp(a.symbol, b.symbol),
  );

  const totals: BlastTotals = {
    symbols: symbols.length,
    callers: downstream.reduce((n, d) => n + d.total_callers, 0),
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };
  const degraded = read.degraded === true;

  return {
    changed_symbols: symbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    downstream,
    summary: formatBlastSummary(totals),
    totals,
    degraded,
    reason: degraded ? (read.reason ?? 'no_data') : null,
    indexed_sha: read.indexedSha ? read.indexedSha : null,
    limits: { max_callers_per_symbol: cap, bfs_depth: read.limits.bfsDepth },
  };
}
