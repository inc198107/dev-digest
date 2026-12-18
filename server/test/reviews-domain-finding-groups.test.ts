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
    expect([...titleWords('SQL injection in db, to be: SQL 42 ab')].sort()).toEqual(['injection', 'sql']);
    expect(titleWords('a b').size).toBe(0);
  });

  /** AC-116: different files never match. */
  it('SPEC-06 AC-116 file must be equal', () => {
    expect(findingsMatch(f(), f({ file: 'src/b.ts' }))).toBe(false);
  });

  /** AC-116: a gap of 3 lines matches, 4 does not; overlap matches. */
  it('SPEC-06 AC-116 line gap 3 vs 4', () => {
    const base = f({ start_line: 10, end_line: 12 });
    expect(findingsMatch(base, f({ start_line: 15, end_line: 16 }))).toBe(true);
    expect(findingsMatch(base, f({ start_line: 16, end_line: 17 }))).toBe(false);
    expect(findingsMatch(base, f({ start_line: 11, end_line: 11 }))).toBe(true);
    expect(findingsMatch(f({ start_line: 20, end_line: 22 }), f({ start_line: 17, end_line: 17 }))).toBe(true);
    expect(findingsMatch(f({ start_line: 20, end_line: 22 }), f({ start_line: 16, end_line: 16 }))).toBe(false);
  });

  /** AC-116: same category matches even with unrelated titles. */
  it('SPEC-06 AC-116 same category is enough', () => {
    expect(findingsMatch(f({ title: 'alpha beta' }), f({ title: 'gamma delta' }))).toBe(true);
  });

  /** AC-116: different category needs half of the shorter title's words (boundary). */
  it('SPEC-06 AC-116 half of the shorter title words', () => {
    const a = f({ category: 'bug', title: 'null pointer deref crash' });
    const half = f({ category: 'security', title: 'null pointer' });
    const under = f({ category: 'security', title: 'null alpha beta gamma' });
    expect(findingsMatch(a, half)).toBe(true);
    expect(findingsMatch(a, under)).toBe(false);
    expect(findingsMatch(a, f({ category: 'security', title: 'null alpha' }))).toBe(true);
  });

  /** AC-116: titles without words of 3+ chars satisfy the word condition. */
  it('SPEC-06 AC-116 words shorter than 3 chars', () => {
    expect(findingsMatch(f({ title: 'a b' }), f({ category: 'security', title: 'xy' }))).toBe(true);
  });

  /** AC-117: a second finding of the same run opens its own group. */
  it('SPEC-06 AC-117 same run cannot share a group', () => {
    const groups = buildFindingGroups([column('r1', [f({ id: 'x1' }), f({ id: 'x2' })])]);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.findings.length)).toEqual([1, 1]);
  });

  /** AC-117: joining goes through the group's first finding only. */
  it('SPEC-06 AC-117 matches only the first finding', () => {
    const first = f({ id: 'p', start_line: 10, end_line: 10, severity: 'CRITICAL' });
    const second = f({ id: 'q', start_line: 13, end_line: 13, severity: 'WARNING' });
    const far = f({ id: 'r', start_line: 16, end_line: 16, severity: 'SUGGESTION' });
    const groups = buildFindingGroups([column('r1', [first]), column('r2', [second]), column('r3', [far])]);
    const g = groups.find((x) => x.id === 'p');
    expect(g?.findings.map((x) => x.id)).toEqual(['p', 'q']);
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
    expect(out).toHaveLength(input.length);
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
    expect(two).toEqual(one);
    expect(shuffled).toEqual(one);
  });

  /** AC-120: card shows min start, max end, first finding title and id. */
  it('SPEC-06 AC-120 group span and title', () => {
    const g = buildFindingGroups([
      column('r1', [f({ id: 'a', start_line: 10, end_line: 12, title: 'First one' })]),
      column('r2', [f({ id: 'b', start_line: 8, end_line: 20, title: 'Other' })]),
    ])[0];
    expect(g?.id).toBe('b');
    expect(g?.title).toBe('Other');
    expect(g?.start_line).toBe(8);
    expect(g?.end_line).toBe(20);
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
    expect(g?.takes.map((t) => t.run_id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
    expect(g?.takes.map((t) => t.stance)).toEqual([
      'flagged',
      'did_not_flag',
      'no_result',
      'no_result',
      'no_result',
      'no_result',
    ]);
    expect(g?.takes[0]).toMatchObject({ finding_id: 'a', severity: 'CRITICAL', run_status: 'done' });
    expect(g?.takes[2]).toMatchObject({ finding_id: null, severity: null, run_status: 'failed' });
  });

  /** AC-124: conflict when a done run did not flag, or when severities differ. */
  it('SPEC-06 AC-124 conflict rules', () => {
    const agree = buildFindingGroups([column('r1', [f()]), column('r2', [f()])])[0];
    expect(agree?.is_conflict).toBe(false);
    const diffSev = buildFindingGroups([column('r1', [f()]), column('r2', [f({ severity: 'CRITICAL' })])])[0];
    expect(diffSev?.is_conflict).toBe(true);
    expect(diffSev?.max_severity).toBe('CRITICAL');
    const missing = buildFindingGroups([column('r1', [f()]), column('r2', [])])[0];
    expect(missing?.is_conflict).toBe(true);
    const failedOther = buildFindingGroups([column('r1', [f()]), column('r2', [], 'failed')])[0];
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
    expect(strip(buildFindingGroups(decided))).toEqual(strip(buildFindingGroups(plain)));
  });
});
