import { describe, expect, it } from 'vitest';
import type { EvalRunStatus } from '@devdigest/shared';
import { finalStatus, isTerminalRunStatus } from '../src/modules/eval/domain/status.js';

describe('eval domain: status', () => {
  it('SPEC-05 AC-77 a run with at least one scored case is done', () => {
    /** one passed among errors is enough */
    expect(finalStatus([{ status: 'error' }, { status: 'passed' }])).toBe('done');
    /** a failed (scored) case counts as scored */
    expect(finalStatus([{ status: 'failed' }])).toBe('done');
  });

  it('SPEC-05 AC-78 a run whose every case errored is failed', () => {
    /** all errors give failed */
    expect(finalStatus([{ status: 'error' }, { status: 'error' }])).toBe('failed');
  });

  it('SPEC-05 AC-77 only running is non-terminal', () => {
    const finals: EvalRunStatus[] = ['done', 'failed', 'cancelled', 'interrupted'];
    /** running continues */
    expect(isTerminalRunStatus('running')).toBe(false);
    /** every other status is final */
    expect(finals.every((s) => isTerminalRunStatus(s))).toBe(true);
  });
});
