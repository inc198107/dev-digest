import type { PrFile } from "@devdigest/shared";

/**
 * Opens a file in Files changed when it is part of the loaded diff.
 * @param files - The loaded file set of the PR.
 * @param path - Repo-relative path from a brief link.
 * @param line - Optional 1-based new-side line.
 * @param onOpenDiff - Navigates to the Files changed tab at the file (and line).
 * @returns True when the file is in the loaded set and `onOpenDiff` was called; false otherwise.
 */
export function openTarget(
  files: readonly PrFile[],
  path: string,
  line: number | undefined,
  onOpenDiff: (file: string, line?: number) => void,
): boolean {
  if (!files.some((f) => f.path === path)) return false;
  onOpenDiff(path, line);
  return true;
}
