/**
 * Changed line ranges of a file (domain ring): pure, reads hunk headers only.
 */

/** A 1-based inclusive range of new-side lines. */
export interface LineRange {
  start: number;
  end: number;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * Extract the new-side ranges from the `@@ -a,b +start,length @@` headers of a patch. Only lines
 * that start with `@@ ` are read; hunk body lines are never inspected (AC-30).
 * @param patch The stored unified patch of one file, or null when there is none.
 * @returns Ranges in patch order; a hunk of length 0 yields no range; length defaults to 1.
 */
export function changedRanges(patch: string | null): LineRange[] {
  if (!patch) return [];
  const ranges: LineRange[] = [];
  for (const line of patch.split('\n')) {
    if (!line.startsWith('@@ ')) continue;
    const m = HUNK_HEADER.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const length = m[2] === undefined ? 1 : Number(m[2]);
    if (length === 0 || start < 1) continue;
    ranges.push({ start, end: start + length - 1 });
  }
  return ranges;
}
