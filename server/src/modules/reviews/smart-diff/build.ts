import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';
import { classifyFile } from './classify.js';

/** A changed file as stored in `pr_files`. */
export interface SmartDiffInputFile {
  path: string;
  additions: number;
  deletions: number;
}

/** The finding fields the builder needs. */
export interface SmartDiffInputFinding {
  file: string;
  start_line: number | null;
  dismissed_at: string | null;
}

/**
 * Group a PR's files by role and attach the lines of live findings.
 * @param files - changed files in GitHub order
 * @param findings - findings of the latest review per agent (dismissed ones are ignored)
 * @returns all five role groups in display order (possibly empty), with a placeholder split suggestion
 */
export function buildSmartDiff(
  files: readonly SmartDiffInputFile[],
  findings: readonly SmartDiffInputFinding[],
): SmartDiff {
  const lines = new Map<string, Set<number>>();
  for (const f of findings) {
    if (f.dismissed_at !== null || f.start_line === null) continue;
    const set = lines.get(f.file) ?? new Set<number>();
    set.add(f.start_line);
    lines.set(f.file, set);
  }
  const byRole = new Map<SmartDiffRole, SmartDiffFile[]>(SMART_DIFF_ROLE_ORDER.map((r) => [r, []]));
  let total = 0;
  for (const file of files) {
    total += file.additions + file.deletions;
    byRole.get(classifyFile(file.path))?.push({
      path: file.path,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: [...(lines.get(file.path) ?? [])].sort((a, b) => a - b),
    });
  }
  return {
    groups: SMART_DIFF_ROLE_ORDER.map((role) => ({ role, files: byRole.get(role) ?? [] })),
    split_suggestion: { too_big: false, total_lines: total, proposed_splits: [] },
  };
}
