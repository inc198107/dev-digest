import type { ContextDocument } from "@devdigest/shared";
import { comparePaths, matchesQuery } from "@/components/project-context";

/** Placeholder id the app uses when no repo is selected. */
const NO_REPO_ID = "_";

/**
 * @param repoId Repository id from the route.
 * @returns True for the "no repo selected" placeholder id.
 */
export function isPlaceholderRepo(repoId: string): boolean {
  return repoId === NO_REPO_ID;
}

/**
 * @param documents Documents of the repo list.
 * @param query Text typed in the search field.
 * @returns The documents whose path contains the query (case-insensitive), in path order.
 */
export function filterDocuments(documents: ContextDocument[], query: string): ContextDocument[] {
  return documents.filter((d) => matchesQuery(d.path, query)).sort((a, b) => comparePaths(a.path, b.path));
}

/**
 * @param status A document status.
 * @returns The `context.row.status` message key for a non-readable status, or null for `ok`.
 */
export function statusLabelKey(status: ContextDocument["status"]): "tooLarge" | "unreadable" | null {
  if (status === "too_large") return "tooLarge";
  if (status === "unreadable") return "unreadable";
  return null;
}
