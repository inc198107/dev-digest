/** Constants for the DiffViewer. */

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** Delay before a deep-link target is scrolled to, so an expanding card has rendered its lines. */
export const TARGET_SCROLL_DELAY_MS = 70;

/** How long the deep-linked line stays highlighted. */
export const TARGET_HIGHLIGHT_MS = 1700;

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
