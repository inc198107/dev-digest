import type { DiffLineKind } from "@/lib/line-diff";

/** Id prefix linking the workflow editor to its problems. */
export const EDITOR_ERROR_ID = "ci-wizard-workflow-problems";

/** Symbol of each diff line kind; the message label is appended so colour is never the only signal (AC-30). */
export const DIFF_MARK: Record<DiffLineKind, string> = { same: " ", add: "+", del: "-" };

/** Message key (under `ci.preview`) of the text label of each changed diff line kind. */
export const DIFF_LABEL_KEY = { add: "diffAdded", del: "diffRemoved" } as const;

/**
 * Formats a byte count.
 * @param bytes Size in bytes.
 * @returns Text such as `12 B` or `3.4 KB`.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
