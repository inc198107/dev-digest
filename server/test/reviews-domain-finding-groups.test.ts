import { describe, it, expect } from 'vitest';
import type { FindingRecord } from '@devdigest/shared';
import {
  buildFindingGroups,
  findingsMatch,
  titleWords,
  type GroupingColumn,
} from '../src/modules/reviews/domain/finding-groups.js';

let seq = 0;
const f = (over: Partial<FindingRecord> = {}): FindingRecord => ({
  id: over.id ?? `f${++seq}`,
  severity: 'WARNING',
  category: 'bug',
  title: 'Something odd here',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 12,
  rationale: 'because',
  confidence: 0.5,
  review_id: 'rev',
  accepted_at: null,
  dismissed_at: null,
  ...over,
});

const column = (
  run_id: string,
  findings: FindingRecord[],
  status: GroupingColumn['status'] = 'done',
): GroupingColumn => ({ run_id, agent_id: `ag-${run_id}`, agent_name: `Agent ${run_id}`, status, findings });

describe('reviews finding-groups domain', () => {
  /** AC-116: titleWords lower-cases and keeps distinct words of 3+ letters or digits. */
  it('SPEC-06 AC-116 titleWords', () => {
    /** Words are lower-cased and de-duplicated, and words shorter than 3 letters or digits ('in', 'db', 'to', 'be', 'ab', '42') are dropped, so only content words drive title matching (AC-116). */
    expect([...titleWords('SQL injection in db, to be: SQL 42 ab')].sort()).toEqual(['injection', 'sql']);
    /** A title made only of 1-2 character words yields an empty set rather than throwing, so the word condition can treat it as vacuously satisfied (AC-116). */
    expect(titleWords('a b').size).toBe(0);
  });

  /** AC-116: different files never match. */
  it('SPEC-06 AC-116 file must be equal', () => {
    /** Findings on different files never describe the same issue, so they must not be grouped across agents even if every other field is equal (AC-116). */
    expect(findingsMatch(f(), f({ file: 'src/b.ts' }))).toBe(false);
  });

  /** AC-116: a gap of 3 lines matches, 4 does not; overlap matches. */
  it('SPEC-06 AC-116 line gap 3 vs 4', () => {
    const base = f({ start_line: 10, end_line: 12 });
    /** A gap of exactly 3 lines between 10-12 and 15-16 is still close enough to be the same issue (AC-116 boundary). */
    expect(findingsMatch(base, f({ start_line: 15, end_line: 16 }))).toBe(true);
    /** A gap of 4 lines is one over the tolerance, so the findings stay in separate groups (AC-116 boundary). */
    expect(findingsMatch(base, f({ start_line: 16, end_line: 17 }))).toBe(false);
    /** Overlapping line ranges always match (AC-116). */
    expect(findingsMatch(base, f({ start_line: 11, end_line: 11 }))).toBe(true);
    /** The gap rule is symmetric: a range 3 lines before the other still matches when the arguments are swapped (AC-116). */
    expect(findingsMatch(f({ start_line: 20, end_line: 22 }), f({ start_line: 17, end_line: 17 }))).toBe(true);
    /** The symmetric 4-line gap is rejected too, so argument order cannot change the verdict (AC-116). */
    expect(findingsMatch(f({ start_line: 20, end_line: 22 }), f({ start_line: 16, end_line: 16 }))).toBe(false);
  });

  /** AC-116: same category matches even with unrelated titles. */
  it('SPEC-06 AC-116 same category is enough', () => {
    /** Same file, close lines and same category are enough; unrelated titles do not block the match (AC-116). */
    expect(findingsMatch(f({ title: 'alpha beta' }), f({ title: 'gamma delta' }))).toBe(true);
  });

  /** AC-116: different category needs half of the shorter title's words (boundary). */
  it('SPEC-06 AC-116 half of the shorter title words', () => {
    const a = f({ category: 'bug', title: 'null pointer deref crash' });
    const half = f({ category: 'security', title: 'null pointer' });
    const under = f({ category: 'security', title: 'null alpha beta gamma' });
    /** Across categories, sharing 2 of the shorter title's 2 words reaches the half threshold, so the findings match (AC-116). */
    expect(findingsMatch(a, half)).toBe(true);
    /** Sharing only 1 of the shorter title's 4 words is below half, so a different category keeps them apart (AC-116). */
    expect(findingsMatch(a, under)).toBe(false);
    /** Sharing exactly 1 of 2 words is exactly half and still counts, pinning the inclusive boundary (AC-116). */
    expect(findingsMatch(a, f({ category: 'security', title: 'null alpha' }))).toBe(true);
  });

  /** AC-116: titles without words of 3+ chars satisfy the word condition. */
  it('SPEC-06 AC-116 words shorter than 3 chars', () => {
    /** When a title has no word of 3+ chars there is nothing to compare, so the word condition holds and location alone decides (AC-116). */
    expect(findingsMatch(f({ title: 'a b' }), f({ category: 'security', title: 'xy' }))).toBe(true);
  });

  /** AC-117: a second finding of the same run opens its own group. */
  it('SPEC-06 AC-117 same run cannot share a group', () => {
    const groups = buildFindingGroups([column('r1', [f({ id: 'x1' }), f({ id: 'x2' })])]);
    /** Two findings of the same agent run are never merged, even if they would match each other: each opens its own group (AC-117). */
    expect(groups).toHaveLength(2);
    /** Each of those groups holds exactly one finding, so a run contributes at most one finding per group (AC-117). */
    expect(groups.map((g) => g.findings.length)).toEqual([1, 1]);
  });

  /** AC-117: joining goes through the group's first finding only. */
  it('SPEC-06 AC-117 matches only the first finding', () => {
    const first = f({ id: 'p', start_line: 10, end_line: 10, severity: 'CRITICAL' });
    const second = f({ id: 'q', start_line: 13, end_line: 13, severity: 'WARNING' });
    const far = f({ id: 'r', start_line: 16, end_line: 16, severity: 'SUGGESTION' });
    const groups = buildFindingGroups([column('r1', [first]), column('r2', [second]), column('r3', [far])]);
    const g = groups.find((x) => x.id === 'p');
    /** The second run's finding at line 13 matches the group's first finding at line 10 (gap 3) and joins it (AC-117). */
    expect(g?.findings.map((x) => x.id)).toEqual(['p', 'q']);
    /** The third finding at line 16 is 6 lines from the group's first finding, so it stays alone even though it is close to the second one: joining is decided against the first finding only (AC-117). */
    expect(groups.find((x) => x.id === 'r')?.findings).toHaveLength(1);
  });

  /** AC-118: every finding ends up in exactly one group, unchanged. */
  it('SPEC-06 AC-118 no finding lost or duplicated', () => {
    const cols = [
      column('r1', [f({ id: 'a1' }), f({ id: 'a2', file: 'src/z.ts', severity: 'CRITICAL' })]),
      column('r2', [f({ id: 'b1' }), f({ id: 'b2', file: 'src/y.ts', severity: 'SUGGESTION' })]),
    ];
    const groups = buildFindingGroups(cols);
    const out = groups.flatMap((g) => g.findings);
    const input = cols.flatMap((c) => c.findings);
    /** Grouping neither drops nor duplicates findings: the total across groups equals the input total (AC-118). */
    expect(out).toHaveLength(input.length);
    /** Every input finding appears exactly once across the groups and is the unchanged original record (AC-118). */
    for (const item of input) expect(out.filter((o) => o === item || o.id === item.id)).toEqual([item]);
  });

  /** AC-119: the same input gives the same output, and in-column order does not matter. */
  it('SPEC-06 AC-119 deterministic and order-independent in a column', () => {
    const x = f({ id: 'x', file: 'src/a.ts', start_line: 1, end_line: 1 });
    const y = f({ id: 'y', file: 'src/b.ts', start_line: 1, end_line: 1 });
    const z = f({ id: 'z', file: 'src/c.ts', start_line: 1, end_line: 1 });
    const one = buildFindingGroups([column('r1', [x, y, z]), column('r2', [f({ id: 'w', file: 'src/b.ts' })])]);
    const two = buildFindingGroups([column('r1', [x, y, z]), column('r2', [f({ id: 'w', file: 'src/b.ts' })])]);
    const shuffled = buildFindingGroups([column('r1', [z, x, y]), column('r2', [f({ id: 'w', file: 'src/b.ts' })])]);
    /** The same input always produces the same groups, so the comparison view does not flicker between requests (AC-119). */
    expect(two).toEqual(one);
    /** The order of findings inside one agent's column does not change the resulting groups (AC-119). */
    expect(shuffled).toEqual(one);
  });

  /** AC-120: card shows min start, max end, first finding title and id. */
  it('SPEC-06 AC-120 group span and title', () => {
    const g = buildFindingGroups([
      column('r1', [f({ id: 'a', start_line: 10, end_line: 12, title: 'First one' })]),
      column('r2', [f({ id: 'b', start_line: 8, end_line: 20, title: 'Other' })]),
    ])[0];
    /** The group id is the id of the group's first finding, which the card uses as its identity (AC-120). */
    expect(g?.id).toBe('b');
    /** The card title comes from the group's first finding, not from the longer or later one (AC-120). */
    expect(g?.title).toBe('Other');
    /** The card start line is the minimum start across all findings in the group (AC-120). */
    expect(g?.start_line).toBe(8);
    /** The card end line is the maximum end across all findings in the group (AC-120). */
    expect(g?.end_line).toBe(20);
    /** flagged_count counts the agents that flagged the group (AC-120). */
    expect(g?.flagged_count).toBe(2);
  });

  /** AC-121, AC-122, AC-123: one take per column in column order with the right stance. */
  it('SPEC-06 AC-121 AC-122 AC-123 takes', () => {
    const g = buildFindingGroups([
      column('r1', [f({ id: 'a', severity: 'CRITICAL' })]),
      column('r2', []),
      column('r3', [], 'failed'),
      column('r4', [], 'queued'),
      column('r5', [], 'cancelled'),
      column('r6', [], 'running'),
    ])[0];
    /** Every column gets exactly one take, in column order, whether or not it flagged anything (AC-121). */
    expect(g?.takes.map((t) => t.run_id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
    /** A done run that flagged is 'flagged', a done run that did not is 'did_not_flag', and a run without a result (failed, queued, cancelled, running) is 'no_result' rather than a false 'did_not_flag' (AC-122, AC-123). */
    expect(g?.takes.map((t) => t.stance)).toEqual([
      'flagged',
      'did_not_flag',
      'no_result',
      'no_result',
      'no_result',
      'no_result',
    ]);
    /** A flagged take links the finding id, its severity and the run status (AC-121). */
    expect(g?.takes[0]).toMatchObject({ finding_id: 'a', severity: 'CRITICAL', run_status: 'done' });
    /** A take without a result has no finding id or severity but still exposes the failed run status (AC-123). */
    expect(g?.takes[2]).toMatchObject({ finding_id: null, severity: null, run_status: 'failed' });
  });

  /** AC-124: conflict when a done run did not flag, or when severities differ. */
  it('SPEC-06 AC-124 conflict rules', () => {
    const agree = buildFindingGroups([column('r1', [f()]), column('r2', [f()])])[0];
    /** Agents that both flag the same severity do not conflict (AC-124). */
    expect(agree?.is_conflict).toBe(false);
    const diffSev = buildFindingGroups([column('r1', [f()]), column('r2', [f({ severity: 'CRITICAL' })])])[0];
    /** Agents that flag the same issue at different severities conflict (AC-124). */
    expect(diffSev?.is_conflict).toBe(true);
    /** The group reports the highest severity among its findings (AC-124). */
    expect(diffSev?.max_severity).toBe('CRITICAL');
    const missing = buildFindingGroups([column('r1', [f()]), column('r2', [])])[0];
    /** A finished run that did not flag the issue conflicts with one that did (AC-124). */
    expect(missing?.is_conflict).toBe(true);
    const failedOther = buildFindingGroups([column('r1', [f()]), column('r2', [], 'failed')])[0];
    /** A failed run has no opinion, so it cannot create a conflict (AC-124). */
    expect(failedOther?.is_conflict).toBe(false);
  });

  /** AC-125: order by severity, flagged count, file, start line. */
  it('SPEC-06 AC-125 group order', () => {
    const cols = [
      column('r1', [
        f({ id: 's1', severity: 'SUGGESTION', file: 'a.ts' }),
        f({ id: 'w1', severity: 'WARNING', file: 'b.ts', start_line: 50, end_line: 50 }),
        f({ id: 'w2', severity: 'WARNING', file: 'a.ts', start_line: 90, end_line: 90 }),
        f({ id: 'c1', severity: 'CRITICAL', file: 'z.ts' }),
        f({ id: 'w3', severity: 'WARNING', file: 'a.ts', start_line: 70, end_line: 70 }),
      ]),
      column('r2', [f({ id: 'w4', severity: 'WARNING', file: 'b.ts', start_line: 50, end_line: 50 })]),
    ];
    /** Groups sort by severity, then by more flagging agents, then by file, then by start line, giving a stable review order (AC-125). */
    expect(buildFindingGroups(cols).map((g) => g.id)).toEqual(['c1', 'w1', 'w3', 'w2', 's1']);
  });

  /** AC-131: accept and dismiss timestamps do not change groups. */
  it('SPEC-06 AC-131 decisions do not move findings', () => {
    const plain = [column('r1', [f({ id: 'a' })]), column('r2', [f({ id: 'b' })])];
    const decided = [
      column('r1', [f({ id: 'a', accepted_at: '2026-01-01T00:00:00Z' })]),
      column('r2', [f({ id: 'b', dismissed_at: '2026-01-01T00:00:00Z' })]),
    ];
    const strip = (gs: ReturnType<typeof buildFindingGroups>) =>
      gs.map((g) => ({ ...g, findings: g.findings.map((x) => x.id) }));
    /** Accepting or dismissing findings never moves them between groups or changes group fields (AC-131). */
    expect(strip(buildFindingGroups(decided))).toEqual(strip(buildFindingGroups(plain)));
  });
});
