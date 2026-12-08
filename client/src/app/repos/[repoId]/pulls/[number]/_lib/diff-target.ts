/** Deep-link target of the Files changed tab: a file path and an optional new-side line. */
export interface DiffTarget {
  file: string;
  line: number | null;
}

/**
 * Reads the deep-link target from the page query (`?file=<path>&line=<n>`).
 * @param search - The current URL search params.
 * @returns The target, or null when `file` is missing or empty; `line` is a positive integer or null.
 */
export function parseDiffTarget(search: URLSearchParams): DiffTarget | null {
  const file = search.get("file");
  if (!file) return null;
  const raw = search.get("line");
  const n = raw !== null && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return { file, line: Number.isSafeInteger(n) && n >= 1 ? n : null };
}

/**
 * Builds a Files changed deep-link.
 * @param basePath - The PR page path without a query.
 * @param file - Repo-relative file path (URL-encoded here).
 * @param line - Optional new-side line number; omitted from the URL when absent.
 * @returns `<basePath>?tab=diff&file=<enc>[&line=<n>]`.
 */
export function diffTargetHref(basePath: string, file: string, line?: number | null): string {
  const base = `${basePath}?tab=diff&file=${encodeURIComponent(file)}`;
  return line != null ? `${base}&line=${line}` : base;
}
