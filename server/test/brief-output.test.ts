import { describe, it, expect } from 'vitest';
import { PrBriefRecord } from '@devdigest/shared';
import {
  BriefModelOutput,
  buildBriefRecord,
  isStale,
  parseFileRef,
  validateOutput,
} from '../src/modules/brief/domain/output.js';
import {
  collectNotes,
  noteBlastDegraded,
  noteBlastUnavailable,
  noteCallersCut,
  noteDescriptionCutBudget,
  noteDescriptionCutChars,
  noteDescriptionEmpty,
  noteFilesCut,
  noteFilesNone,
  noteIntentMissing,
  noteIntentOlder,
  noteSpecCut,
  noteSpecOverBudget,
  noteSpecSkipped,
  noteSpecsNone,
} from '../src/modules/brief/domain/notes.js';

const allowed = new Set(['a.ts', 'src/b.ts']);
const risk = (refs: string[], title = 't') => ({
  kind: 'security' as const,
  title,
  explanation: 'e',
  severity: 'high' as const,
  file_refs: refs,
});

describe('parseFileRef', () => {
  it('parses path, path:n, path:start-end', () => {
    expect(parseFileRef('a.ts')).toEqual({ path: 'a.ts', range: null });
    expect(parseFileRef('a.ts:3')).toEqual({ path: 'a.ts', range: { start: 3, end: 3 } });
    expect(parseFileRef('a.ts:5-9')).toEqual({ path: 'a.ts', range: { start: 5, end: 9 } });
  });

  it('rejects inverted ranges and zero', () => {
    expect(parseFileRef('a.ts:9-5')).toBeNull();
    expect(parseFileRef('a.ts:0')).toBeNull();
    expect(parseFileRef('a.ts:0-4')).toBeNull();
  });

  it('treats a non-numeric suffix as part of the path', () => {
    expect(parseFileRef('dir:x/a.ts')).toEqual({ path: 'dir:x/a.ts', range: null });
    expect(parseFileRef('')).toBeNull();
  });
});

describe('validateOutput', () => {
  const output = (over: Partial<BriefModelOutput>): BriefModelOutput => ({
    summary: 's',
    risks: [],
    review_focus: [],
    ...over,
  });

  it('normalizes refs and drops malformed, relative and case-different paths', () => {
    const v = validateOutput(
      output({
        risks: [
          risk(['a.ts', 'a.ts:3', 'a.ts:5-9', 'a.ts:9-5', 'a.ts:0', './a.ts', '/a.ts', 'A.ts']),
        ],
      }),
      allowed,
    );
    expect(v.risks[0]!.file_refs).toEqual(['a.ts', 'a.ts:3-3', 'a.ts:5-9']);
    expect(v.dropped.risks).toBe(0);
  });

  it('removes a risk left without refs and counts it', () => {
    const v = validateOutput(output({ risks: [risk(['nope.ts']), risk(['a.ts'], 'keep')] }), allowed);
    expect(v.risks.map((r) => r.title)).toEqual(['keep']);
    expect(v.dropped.risks).toBe(1);
  });

  it('removes focus with a foreign path and keeps one outside changed ranges', () => {
    const v = validateOutput(
      output({
        review_focus: [
          { file: 'other.ts', line: 1, reason: 'x' },
          { file: 'a.ts', line: 99999, reason: 'far away' },
        ],
      }),
      allowed,
    );
    expect(v.review_focus).toEqual([{ file: 'a.ts', line: 99999, reason: 'far away' }]);
    expect(v.dropped.review_focus).toBe(1);
  });

  it('keeps the first 6 risks and 8 focus items after removal', () => {
    const v = validateOutput(
      output({
        risks: Array.from({ length: 7 }, (_, i) => risk(['a.ts'], `r${i}`)),
        review_focus: Array.from({ length: 9 }, (_, i) => ({ file: 'a.ts', line: i + 1, reason: 'r' })),
      }),
      allowed,
    );
    expect(v.risks.map((r) => r.title)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    expect(v.review_focus).toHaveLength(8);
    expect(v.dropped).toEqual({ risks: 0, review_focus: 0 });
  });
});

describe('BriefModelOutput schema', () => {
  const valid = { summary: 's', risks: [risk(['a.ts'])], review_focus: [{ file: 'a.ts', line: 1, reason: 'r' }] };

  it('accepts a valid output', () => {
    expect(BriefModelOutput.safeParse(valid).success).toBe(true);
  });

  it('rejects an unknown kind, line 0, a missing property and extra keys', () => {
    expect(BriefModelOutput.safeParse({ ...valid, risks: [{ ...risk(['a.ts']), kind: 'weird' }] }).success).toBe(false);
    expect(
      BriefModelOutput.safeParse({ ...valid, review_focus: [{ file: 'a.ts', line: 0, reason: 'r' }] }).success,
    ).toBe(false);
    expect(BriefModelOutput.safeParse({ summary: 's', risks: [] }).success).toBe(false);
    expect(BriefModelOutput.safeParse({ ...valid, extra: 1 }).success).toBe(false);
  });
});

describe('buildBriefRecord and isStale', () => {
  it('builds a record that passes the contract once stale is added', () => {
    const validated = validateOutput({ summary: 's', risks: [risk(['a.ts'])], review_focus: [] }, allowed);
    const rec = buildBriefRecord({
      prId: 'pr1',
      headSha: 'abc',
      generatedAt: '2026-12-05T00:00:00.000Z',
      model: 'm',
      tokensIn: 10,
      tokensOut: 5,
      costUsd: null,
      missing: ['n'],
      validated,
      intent: null,
      blast: null,
    });
    expect('stale' in rec).toBe(false);
    expect(rec.brief.history).toEqual({ history: [] });
    expect(PrBriefRecord.safeParse({ ...rec, stale: false }).success).toBe(true);
  });

  it('isStale is true exactly when the SHAs differ', () => {
    expect(isStale('a', 'a')).toBe(false);
    expect(isStale('a', 'b')).toBe(true);
  });
});

describe('missing-data notes', () => {
  it('has the exact 14 texts of the spec table', () => {
    expect([
      noteIntentMissing(),
      noteIntentOlder(),
      noteBlastDegraded('index_partial'),
      noteBlastUnavailable(),
      noteSpecsNone(),
      noteSpecSkipped('docs/a.md', 'unreadable'),
      noteSpecCut('docs/a.md'),
      noteSpecOverBudget('docs/a.md'),
      noteDescriptionEmpty(),
      noteDescriptionCutChars(),
      noteDescriptionCutBudget(),
      noteFilesNone(),
      noteFilesCut(2, 9),
      noteCallersCut(3, 7),
    ]).toEqual([
      'Intent: not computed for this PR',
      'Intent: computed for an older commit',
      'Blast radius: incomplete (index_partial)',
      'Blast radius: unavailable',
      'Specs: none attached for this repo',
      'Spec docs/a.md: skipped (unreadable)',
      'Spec docs/a.md: cut to fit the 8,000-token budget',
      'Spec docs/a.md: skipped, over the 8,000-token budget',
      'PR description: empty',
      'PR description: cut to 4,000 characters',
      'PR description: cut to fit the 8,000-token budget',
      'Changed files: none stored for this PR',
      'Changed files: 2 of 9 sent (8,000-token budget)',
      'Blast radius callers: 3 of 7 sent (8,000-token budget)',
    ]);
  });

  it('collects notes in table order and none when nothing is missing', () => {
    const base = {
      intent: 'current' as const,
      blastDegradedReason: null,
      blastUnavailable: false,
      specsNone: false,
      specsSkipped: [],
      input: {
        descriptionEmpty: false,
        descriptionCutChars: false,
        descriptionCutByBudget: false,
        filesNone: false,
        filesCut: null,
        callersCut: null,
        specsCut: [],
        specsOverBudget: [],
      },
    };
    expect(collectNotes(base)).toEqual([]);
    expect(
      collectNotes({
        ...base,
        intent: 'older',
        blastUnavailable: true,
        specsSkipped: [{ path: 'p', reason: 'no clone' }],
        input: { ...base.input, filesNone: true, descriptionEmpty: true },
      }),
    ).toEqual([
      'Intent: computed for an older commit',
      'Blast radius: unavailable',
      'Spec p: skipped (no clone)',
      'PR description: empty',
      'Changed files: none stored for this PR',
    ]);
  });
});
