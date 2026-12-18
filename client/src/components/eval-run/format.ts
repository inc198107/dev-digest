/**
 * Pure formatters of the eval metrics. Each returns `null` for a missing value so the
 * component draws the translated dash itself (SPEC-05 AC-94, AC-95).
 */

/**
 * @param ratio A 0..1 share, or null/undefined when the denominator was zero.
 * @returns The percentage with at most one decimal and a `%` sign ("82.5%", "80%"), or null.
 */
export function formatRatio(ratio: number | null | undefined): string | null {
  if (ratio == null || Number.isNaN(ratio)) return null;
  const pct = Math.round(ratio * 1000) / 10;
  return `${pct}%`;
}

/**
 * @param pp A change in percentage points, or null/undefined when it is unknown.
 * @returns The signed value with one decimal ("+3.0", "-1.5", "0.0"), or null.
 */
export function formatPp(pp: number | null | undefined): string | null {
  if (pp == null || Number.isNaN(pp)) return null;
  const fixed = pp.toFixed(1);
  return pp > 0 ? `+${fixed}` : fixed;
}

/**
 * @param usd A cost in dollars, or null/undefined when the provider reported none.
 * @returns "$0.00" for zero, four decimals below one cent, two decimals otherwise; or null.
 */
export function formatCost(usd: number | null | undefined): string | null {
  if (usd == null || Number.isNaN(usd)) return null;
  if (usd === 0) return "$0.00";
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

/**
 * @param hash A hex fingerprint, or null/undefined/empty.
 * @returns Its first six characters, or null.
 */
export function shortHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  return hash.slice(0, 6);
}
