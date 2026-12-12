import { describe, it, expect } from 'vitest';
import {
  EvalRun,
  EvalExpectation,
  FindingRecord,
  EvalRunStartBody,
  EvalDashboard,
} from '@devdigest/shared';

const UUID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';

const run = {
  recall: 0.5,
  precision: 0.5,
  citation_accuracy: 1,
  reviewed_recall: null,
  reviewed_precision: null,
  cases_passed: 1,
  cases_failed: 0,
  cases_error: 0,
  invalid_citations: 0,
  near_misses: 0,
  unlabelled: 0,
  pairs_total: 0,
  pairs_reviewed: 0,
  duration_ms: null,
  cost_usd: null,
};

const finding = {
  id: 'f1',
  file: 'a.ts',
  start_line: 1,
  end_line: 2,
  severity: 'WARNING',
  category: 'bug',
  title: 't',
  rationale: 'r',
  confidence: 0.5,
  review_id: 'r1',
  accepted_at: null,
  dismissed_at: null,
};

describe('eval contracts', () => {
  it('SPEC-05 AC-94: EvalRun accepts a null ratio and rejects one above 1', () => {
    /** A null ratio means an empty denominator; a ratio above 1 is invalid. */
    expect(EvalRun.safeParse({ ...run, recall: null }).success).toBe(true);
    /** A ratio above 1 is out of range and must be rejected (AC-94). */
    expect(EvalRun.safeParse({ ...run, recall: 1.2 }).success).toBe(false);
  });

  it('SPEC-05 AC-44: EvalExpectation accepts the minimal shape and rejects bad fields', () => {
    const ok = { file: 'a.ts', start_line: 1, end_line: 1, category: 'bug', must_mention: [] };
    /** The minimal expectation is valid; docs category, line 0 and blank mention are not. */
    expect(EvalExpectation.safeParse(ok).success).toBe(true);
    /** A category outside the allowed set (docs) must be rejected (AC-44). */
    expect(EvalExpectation.safeParse({ ...ok, category: 'docs' }).success).toBe(false);
    /** A start_line of 0 is below the 1-based minimum and must be rejected (AC-44). */
    expect(EvalExpectation.safeParse({ ...ok, start_line: 0 }).success).toBe(false);
    /** An empty must_mention string is meaningless and must be rejected (AC-44). */
    expect(EvalExpectation.safeParse({ ...ok, must_mention: [''] }).success).toBe(false);
  });

  it('SPEC-05 AC-21: FindingRecord accepts a missing, null or string eval_case_id', () => {
    /** The link is optional so older payloads still parse. */
    expect(FindingRecord.safeParse(finding).success).toBe(true);
    /** A null eval_case_id means no linked case and must stay valid (AC-21). */
    expect(FindingRecord.safeParse({ ...finding, eval_case_id: null }).success).toBe(true);
    /** A string eval_case_id links the finding to a case and must be accepted (AC-21). */
    expect(FindingRecord.safeParse({ ...finding, eval_case_id: UUID }).success).toBe(true);
  });

  it('SPEC-05 AC-53: EvalRunStartBody accepts {} and a case list but not an empty list', () => {
    /** An empty subset is rejected; omitting it means all active cases. */
    expect(EvalRunStartBody.safeParse({}).success).toBe(true);
    /** A non-empty case_ids list selects a subset of cases and must be accepted (AC-53). */
    expect(EvalRunStartBody.safeParse({ case_ids: [UUID] }).success).toBe(true);
    /** An empty case_ids list selects nothing and must be rejected (AC-53). */
    expect(EvalRunStartBody.safeParse({ case_ids: [] }).success).toBe(false);
  });

  it('SPEC-05 AC-130: EvalDashboard accepts alert null', () => {
    /** The dashboard alert is always null. */
    expect(EvalDashboard.safeParse({ agents: [], recent_runs: [], alert: null }).success).toBe(true);
  });
});
