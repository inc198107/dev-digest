import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { diffFromPrFiles } from '../src/modules/reviews/diff-loader.js';
import {
  assembleCaseDiff,
  firstExpectationOutsideDiff,
  locationInDiff,
} from '../src/modules/eval/domain/diff.js';

const patchA = '@@ -1,3 +1,4 @@\n one\n+two\n three\n four';
const files = [
  { path: 'src/a.ts', patch: patchA },
  { path: 'src/empty.ts', patch: '' },
  { path: 'src/b.ts', patch: null },
];

describe('eval domain: diff', () => {
  it('SPEC-05 AC-8 the assembled diff equals the diff of diffFromPrFiles on the same files', async () => {
    const fake = { getPrFiles: async () => files } as unknown as Parameters<
      typeof diffFromPrFiles
    >[0];
    const loaded = await diffFromPrFiles(fake, 'pr-1');
    /** the case diff parses to the same structure the review loader builds */
    expect(parseUnifiedDiff(assembleCaseDiff(files))).toEqual(loaded);
  });

  it('SPEC-05 AC-8 the text uses the git header format and skips empty patches', () => {
    /** each file gets diff/---/+++ headers then its patch; empty patches are skipped */
    expect(assembleCaseDiff(files)).toBe(
      `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n${patchA}`,
    );
  });

  it('SPEC-05 AC-12 all-empty patches give an empty string', () => {
    /** no usable patch means an empty diff */
    expect(
      assembleCaseDiff([
        { path: 'x', patch: '' },
        { path: 'y', patch: null },
      ]),
    ).toBe('');
    /** no files means an empty diff */
    expect(assembleCaseDiff([])).toBe('');
  });

  const diff = parseUnifiedDiff(assembleCaseDiff(files));

  it('SPEC-05 AC-13 a file outside the diff is refused', () => {
    /** a file not in the diff is not a valid location */
    expect(locationInDiff(diff, { file: 'src/zzz.ts', start_line: 1, end_line: 1 })).toBe(false);
  });

  it('SPEC-05 AC-13 lines outside every hunk are refused', () => {
    /** lines beyond the hunk's new side are not valid */
    expect(locationInDiff(diff, { file: 'src/a.ts', start_line: 50, end_line: 60 })).toBe(false);
  });

  it('SPEC-05 AC-13 a range touching one hunk line is accepted', () => {
    /** a range overlapping a single new-side hunk line is valid */
    expect(locationInDiff(diff, { file: 'src/a.ts', start_line: 4, end_line: 90 })).toBe(true);
  });

  it('SPEC-05 AC-45 the first offending expectation is reported 1-based', () => {
    const ok = {
      file: 'src/a.ts',
      start_line: 1,
      end_line: 2,
      category: 'bug' as const,
      must_mention: [],
    };
    const bad = { ...ok, file: 'src/zzz.ts' };
    /** the position of the first expectation outside the diff is returned */
    expect(firstExpectationOutsideDiff(diff, [ok, bad, bad])).toBe(2);
    /** all inside gives null */
    expect(firstExpectationOutsideDiff(diff, [ok])).toBeNull();
  });
});
