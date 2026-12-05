import type { BlastDegradedReason, BlastRadius, ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { RESYNC_REASONS, SHORT_SHA_LENGTH } from "./constants";

/**
 * Stable identity of a changed symbol (the same name can be declared in two files).
 * @param file Declaring file.
 * @param name Symbol name.
 * @returns The composite key string.
 */
export function symbolKey(file: string, name: string): string {
  return `${file}\u0000${name}`;
}

/**
 * Changed symbols that no downstream group covers (nothing calls them), in response order.
 * @param blast The blast map.
 * @returns The uncovered changed symbols.
 */
export function symbolsWithoutCallers(blast: BlastRadius): ChangedSymbol[] {
  const covered = new Set(blast.downstream.map((g) => symbolKey(g.file, g.symbol)));
  return blast.changed_symbols.filter((s) => !covered.has(symbolKey(s.file, s.name)));
}

/**
 * Commit a caller line number refers to: the indexed commit, else the PR head.
 * @param blast The blast map.
 * @param headSha PR head sha, used when the map came from a scan (no indexed sha).
 * @returns The sha to link caller lines against.
 */
export function callerLinkSha(blast: BlastRadius, headSha: string): string {
  return blast.indexed_sha ?? headSha;
}

/**
 * Whether a resync button makes sense for a degraded reason.
 * @param reason The map's degraded reason, or null when it is not degraded.
 * @returns True when a resync can fix the reason.
 */
export function canResync(reason: BlastDegradedReason | null): boolean {
  return reason !== null && RESYNC_REASONS[reason];
}

/**
 * Whether the server cut the caller list of a group.
 * @param group One downstream group.
 * @returns True when more callers exist than are listed.
 */
export function isCapped(group: Pick<DownstreamImpact, "callers" | "total_callers">): boolean {
  return group.total_callers > group.callers.length;
}

/**
 * Abbreviated commit sha for display.
 * @param sha Full sha.
 * @returns The leading characters of the sha.
 */
export function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

/**
 * Readable message of a failed request.
 * @param error Any thrown value.
 * @returns The ApiError message, or null for other values.
 */
export function errorMessage(error: unknown): string | null {
  return error instanceof ApiError && error.message ? error.message : null;
}
