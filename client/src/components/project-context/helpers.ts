import type { ContextAttachment, ContextDocument } from "@devdigest/shared";

/** What a row says about its document: the list status, or `missing` for an attachment that cannot be read. */
export type RowStatus = ContextDocument["status"] | "missing";

/** One row of the document list in a tab. */
export interface DocRowModel {
  path: string;
  /** Null for a missing attachment whose type cannot be derived. */
  type: string | null;
  /** Null when the size is unknown or not shown (too large, unreadable, missing). */
  tokens: number | null;
  status: RowStatus;
  attached: boolean;
}

/**
 * Orders paths by UTF-16 code units, the same order the server uses (not `localeCompare`).
 * @param a First path.
 * @param b Second path.
 * @returns Negative, zero or positive, as for `Array.sort`.
 */
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * @param path Repo-relative document path.
 * @param query Text typed in a search field.
 * @returns True when the path contains the query, ignoring case; a blank query matches everything.
 */
export function matchesQuery(path: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === "" || path.toLowerCase().includes(needle);
}

/**
 * Rows of a tab: the owner's own attachments first, in attach order (readable and missing alike, even
 * beyond the list cut-off), then the other discovered documents in path order.
 * @param documents Documents of the repo list.
 * @param attached The owner's own attachments for the repo.
 * @returns The rows, unfiltered.
 */
export function buildRows(documents: ContextDocument[], attached: ContextAttachment[]): DocRowModel[] {
  const own = new Set(attached.map((a) => a.path));
  const ownRows = attached.map(
    (a): DocRowModel => ({ path: a.path, type: a.type, tokens: a.tokens, status: a.status, attached: true }),
  );
  const otherRows = documents
    .filter((d) => !own.has(d.path))
    .sort((a, b) => comparePaths(a.path, b.path))
    .map(
      (d): DocRowModel => ({ path: d.path, type: d.type, tokens: d.tokens, status: d.status, attached: false }),
    );
  return [...ownRows, ...otherRows];
}

/**
 * Counts for the agent header "N of M attached": N is the readable own attachments, M the discovered
 * documents plus readable own attachments beyond the list cut-off. Missing and inherited rows count in neither.
 * @param documents Documents of the repo list.
 * @param attached The owner's own attachments for the repo.
 * @returns The two counts.
 */
export function attachCounts(
  documents: ContextDocument[],
  attached: ContextAttachment[],
): { attached: number; total: number } {
  const listed = new Set(documents.map((d) => d.path));
  const readable = attached.filter((a) => a.status === "ok");
  return { attached: readable.length, total: documents.length + readable.filter((a) => !listed.has(a.path)).length };
}

/**
 * @param current Attached paths in attach order.
 * @param path The path being toggled.
 * @param attach True to attach (appended last), false to detach.
 * @returns The new full list of paths.
 */
export function nextPaths(current: string[], path: string, attach: boolean): string[] {
  const rest = current.filter((p) => p !== path);
  return attach ? [...rest, path] : rest;
}
