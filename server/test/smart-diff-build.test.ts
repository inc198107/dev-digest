import { describe, it, expect } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import { buildSmartDiff, type SmartDiffInputFinding } from '../src/modules/reviews/smart-diff/build.js';
import { pickLatestReviewPerAgent } from '../src/modules/reviews/smart-diff/latest-reviews.js';

const finding = (file: string, line: number | null, dismissed = false): SmartDiffInputFinding => ({
  file,
  start_line: line,
  dismissed_at: dismissed ? '2026-01-01T00:00:00.000Z' : null,
});

describe('buildSmartDiff', () => {
  it('always emits the five groups in display order, even for no files', () => {
    const r = buildSmartDiff([], []);
    expect(r.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(r.groups.every((g) => g.files.length === 0)).toBe(true);
    expect(r.split_suggestion).toEqual({ too_big: false, total_lines: 0, proposed_splits: [] });
  });

  it('keeps input order inside a group and sums total_lines', () => {
    const r = buildSmartDiff(
      [
        { path: 'src/b.ts', additions: 3, deletions: 1 },
        { path: 'pnpm-lock.yaml', additions: 10, deletions: 0 },
        { path: 'src/a.ts', additions: 2, deletions: 2 },
      ],
      [],
    );
    expect(r.groups[0]?.files.map((f) => f.path)).toEqual(['src/b.ts', 'src/a.ts']);
    expect(r.groups[4]?.files.map((f) => f.path)).toEqual(['pnpm-lock.yaml']);
    expect(r.split_suggestion.total_lines).toBe(18);
  });

  it('excludes dismissed and line-less findings; sorts and dedupes lines', () => {
    const r = buildSmartDiff(
      [{ path: 'src/a.ts', additions: 1, deletions: 0 }],
      [finding('src/a.ts', 9), finding('src/a.ts', 3), finding('src/a.ts', 9), finding('src/a.ts', 5, true), finding('src/a.ts', null)],
    );
    expect(r.groups[0]?.files[0]?.finding_lines).toEqual([3, 9]);
  });

  it('2 files with 5 findings gives exactly 2 files with finding_lines', () => {
    const files = ['src/a.ts', 'src/b.ts', 'src/c.ts'].map((path) => ({ path, additions: 1, deletions: 1 }));
    const r = buildSmartDiff(files, [
      finding('src/a.ts', 1),
      finding('src/a.ts', 2),
      finding('src/a.ts', 3),
      finding('src/b.ts', 4),
      finding('src/b.ts', 5),
    ]);
    const withLines = r.groups.flatMap((g) => g.files).filter((f) => f.finding_lines.length > 0);
    expect(withLines.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('result satisfies the SmartDiff contract', () => {
    const r = buildSmartDiff([{ path: 'a.ts', additions: 1, deletions: 2 }], [finding('a.ts', 1)]);
    expect(SmartDiff.safeParse(r).success).toBe(true);
  });
});

describe('pickLatestReviewPerAgent', () => {
  it('keeps the newest review per agent and ignores summaries', () => {
    const input = [
      { id: 'sum', agent_id: 'a1', kind: 'summary' as const },
      { id: 'new', agent_id: 'a1', kind: 'review' as const },
      { id: 'other', agent_id: 'a2', kind: 'review' as const },
      { id: 'old', agent_id: 'a1', kind: 'review' as const },
    ];
    expect(pickLatestReviewPerAgent(input).map((r) => r.id)).toEqual(['new', 'other']);
  });
});
