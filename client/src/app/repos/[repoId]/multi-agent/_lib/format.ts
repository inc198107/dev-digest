/**
 * Wall-clock time of a run as seconds with one decimal.
 * @param ms - duration in milliseconds
 * @returns for example `"12.4"`
 */
export function formatWallClock(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/**
 * Token count with thousands separators.
 * @param tokens - number of tokens
 * @returns for example `"12,345"`
 */
export function formatTokens(tokens: number): string {
  return tokens.toLocaleString("en-US");
}
