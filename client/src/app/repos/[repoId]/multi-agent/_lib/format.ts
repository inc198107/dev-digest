/**
 * Token count with thousands separators.
 * @param tokens - number of tokens
 * @returns for example `"12,345"`
 */
export function formatTokens(tokens: number): string {
  return tokens.toLocaleString("en-US");
}
