import { describe, it, expect } from 'vitest';
import {
  columnStatus,
  multiAgentRunStatus,
  totalCostUsd,
  totalTokens,
  wallClockMs,
  type ColumnTotalsInput,
} from '../src/modules/reviews/domain/multi-agent-status.js';

const col = (over: Partial<ColumnTotalsInput>): ColumnTotalsInput => ({
  status: 'done',
  tokens_in: null,
  tokens_out: null,
  cost_usd: null,
  ...over,
});

describe('reviews multi-agent status domain', () => {
  /** AC-31: a running run waiting for a slot is queued; other statuses pass through. */
  it('SPEC-06 AC-31 columnStatus maps queued', () => {
    expect(columnStatus('running', true)).toBe('queued');
    expect(columnStatus('running', false)).toBe('running');
    expect(columnStatus('done', false)).toBe('done');
    expect(columnStatus('failed', false)).toBe('failed');
    expect(columnStatus('cancelled', true)).toBe('cancelled');
  });

  /** AC-31: an unknown status throws a plain Error. */
  it('SPEC-06 AC-31 columnStatus rejects unknown values', () => {
    expect(() => columnStatus('weird', false)).toThrow(Error);
    expect(() => columnStatus(null, false)).toThrow(/Unknown/);
  });

  /** AC-33: any queued or running makes the run running. */
  it('SPEC-06 AC-33 running while any is queued or running', () => {
    expect(multiAgentRunStatus(['done', 'queued'])).toBe('running');
    expect(multiAgentRunStatus(['failed', 'running'])).toBe('running');
  });

  /** AC-33: all done is done. */
  it('SPEC-06 AC-33 all done is done', () => {
    expect(multiAgentRunStatus(['done', 'done'])).toBe('done');
  });

  /** AC-33: some done and some failed or cancelled is partial. */
  it('SPEC-06 AC-33 mixed is partial', () => {
    expect(multiAgentRunStatus(['done', 'failed'])).toBe('partial');
    expect(multiAgentRunStatus(['done', 'cancelled'])).toBe('partial');
  });

  /** AC-33: none done and none active is failed, also for empty and all cancelled. */
  it('SPEC-06 AC-33 no done is failed', () => {
    expect(multiAgentRunStatus([])).toBe('failed');
    expect(multiAgentRunStatus(['cancelled', 'cancelled'])).toBe('failed');
    expect(multiAgentRunStatus(['failed', 'cancelled'])).toBe('failed');
  });

  /** AC-34: wall clock is completed minus ran, null while incomplete. */
  it('SPEC-06 AC-34 wallClockMs', () => {
    const ran = new Date('2026-01-01T00:00:00.000Z');
    expect(wallClockMs(ran, new Date('2026-01-01T00:00:03.250Z'))).toBe(3250);
    expect(wallClockMs(ran, null)).toBeNull();
  });

  /** AC-35: tokens in and out are summed, null counts as 0, all statuses count. */
  it('SPEC-06 AC-35 totalTokens', () => {
    expect(totalTokens([])).toBe(0);
    expect(
      totalTokens([
        col({ tokens_in: 10, tokens_out: 5 }),
        col({ status: 'failed', tokens_in: 7, tokens_out: null }),
        col({ tokens_in: null, tokens_out: null }),
      ]),
    ).toBe(22);
  });

  /** AC-36: only done columns with a cost count; a failed run's cost is ignored. */
  it('SPEC-06 AC-36 totalCostUsd ignores failed runs', () => {
    expect(
      totalCostUsd([
        col({ cost_usd: 0.5 }),
        col({ cost_usd: 0.25 }),
        col({ status: 'failed', cost_usd: 9 }),
        col({ cost_usd: null }),
      ]),
    ).toBe(0.75);
  });

  /** AC-36: null when no cost is known. */
  it('SPEC-06 AC-36 totalCostUsd is null when nothing is known', () => {
    expect(totalCostUsd([])).toBeNull();
    expect(totalCostUsd([col({ cost_usd: null }), col({ status: 'failed', cost_usd: 1 })])).toBeNull();
  });
});
