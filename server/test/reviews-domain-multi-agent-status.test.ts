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
    /** A run that is still 'running' in the database but waits for a slot is shown as queued (AC-31). */
    expect(columnStatus('running', true)).toBe('queued');
    /** A running run that holds a slot stays running (AC-31). */
    expect(columnStatus('running', false)).toBe('running');
    /** Terminal statuses pass through unchanged (AC-31). */
    expect(columnStatus('done', false)).toBe('done');
    /** A failed run stays failed (AC-31). */
    expect(columnStatus('failed', false)).toBe('failed');
    /** The queued flag only reinterprets 'running': a cancelled run stays cancelled even if the queue still lists it (AC-31). */
    expect(columnStatus('cancelled', true)).toBe('cancelled');
  });

  /** AC-31: an unknown status throws a plain Error. */
  it('SPEC-06 AC-31 columnStatus rejects unknown values', () => {
    /** An unrecognised database status is a programming error and must surface as an Error, not be mapped silently (AC-31). */
    expect(() => columnStatus('weird', false)).toThrow(Error);
    /** A null status is rejected with an 'Unknown ...' message that names the problem (AC-31). */
    expect(() => columnStatus(null, false)).toThrow(/Unknown/);
  });

  /** AC-33: any queued or running makes the run running. */
  it('SPEC-06 AC-33 running while any is queued or running', () => {
    /** While any column is still queued the whole run is running, even if others are done (AC-33). */
    expect(multiAgentRunStatus(['done', 'queued'])).toBe('running');
    /** While any column is still running the whole run is running, even if others failed (AC-33). */
    expect(multiAgentRunStatus(['failed', 'running'])).toBe('running');
  });

  /** AC-33: all done is done. */
  it('SPEC-06 AC-33 all done is done', () => {
    /** When every column is done the multi-agent run is done (AC-33). */
    expect(multiAgentRunStatus(['done', 'done'])).toBe('done');
  });

  /** AC-33: some done and some failed or cancelled is partial. */
  it('SPEC-06 AC-33 mixed is partial', () => {
    /** At least one done and one failed column means partial success (AC-33). */
    expect(multiAgentRunStatus(['done', 'failed'])).toBe('partial');
    /** A cancelled column next to a done one is also partial, not failed (AC-33). */
    expect(multiAgentRunStatus(['done', 'cancelled'])).toBe('partial');
  });

  /** AC-33: none done and none active is failed, also for empty and all cancelled. */
  it('SPEC-06 AC-33 no done is failed', () => {
    /** A run with no columns has nothing done and nothing active, so it is failed (AC-33). */
    expect(multiAgentRunStatus([])).toBe('failed');
    /** If every column was cancelled nothing succeeded, so the run is failed (AC-33). */
    expect(multiAgentRunStatus(['cancelled', 'cancelled'])).toBe('failed');
    /** Failed and cancelled columns without any done one make the run failed (AC-33). */
    expect(multiAgentRunStatus(['failed', 'cancelled'])).toBe('failed');
  });

  /** AC-34: wall clock is completed minus ran, null while incomplete. */
  it('SPEC-06 AC-34 wallClockMs', () => {
    const ran = new Date('2026-01-01T00:00:00.000Z');
    /** Wall clock is completion time minus start time in milliseconds (AC-34). */
    expect(wallClockMs(ran, new Date('2026-01-01T00:00:03.250Z'))).toBe(3250);
    /** A run that has not completed has no wall clock yet, so it is null rather than a running total (AC-34). */
    expect(wallClockMs(ran, null)).toBeNull();
  });

  /** AC-35: tokens in and out are summed, null counts as 0, all statuses count. */
  it('SPEC-06 AC-35 totalTokens', () => {
    /** With no columns the token total is 0, not null (AC-35). */
    expect(totalTokens([])).toBe(0);
    /** Tokens in and out are summed over all columns, failed ones included, and a null count adds 0: 10+5+7 = 22 (AC-35). */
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
    /** Only done columns with a known cost are summed (0.5 + 0.25); a failed run's cost and a null cost are ignored (AC-36). */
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
    /** With no columns the cost is unknown (null), not 0 (AC-36). */
    expect(totalCostUsd([])).toBeNull();
    /** When no done column has a cost the total stays null instead of showing a misleading 0 or the failed run's cost (AC-36). */
    expect(totalCostUsd([col({ cost_usd: null }), col({ status: 'failed', cost_usd: 1 })])).toBeNull();
  });
});
