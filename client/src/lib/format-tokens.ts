const THOUSAND = 1000;

/**
 * Formats a token count for display: below 1,000 as an integer, from 1,000 as thousands with
 * one decimal and a `K` suffix, without a trailing `.0` (`950`, `1.2K`, `4K`).
 * @param n Token count.
 * @returns The short label.
 */
export function formatTokenSize(n: number): string {
  if (n < THOUSAND) return String(Math.round(n));
  return `${(n / THOUSAND).toFixed(1).replace(/\.0$/, "")}K`;
}
