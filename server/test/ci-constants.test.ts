import { describe, expect, it } from 'vitest';
import {
  CI_ACTION_PINS,
  CI_RATE_LIMITS,
  CI_RESULT_MAX_BYTES,
  CI_RUNS_PAGE_SIZE,
  CI_RUNS_PER_REFRESH,
  CI_WORKFLOW_MAX_CHARS,
} from '../src/modules/ci/constants.js';
import { githubFailureOf } from '../src/modules/ci/domain/github-failure.js';

describe('ci constants', () => {
  /** AC-62: every action is pinned to a 40-hex SHA with a release tag. */
  it('AC-62 pins are full SHAs with release tags for the three actions', () => {
    /** The three pinned actions are checkout, setup-node and upload-artifact, in that order. */
    expect(CI_ACTION_PINS.map((p) => p.action)).toEqual([
      'actions/checkout',
      'actions/setup-node',
      'actions/upload-artifact',
    ]);
    for (const pin of CI_ACTION_PINS) {
      /** A pin must be a full commit SHA. */
      expect(pin.sha).toMatch(/^[0-9a-f]{40}$/);
      /** A pin must name its release. */
      expect(pin.tag).toMatch(/^v\d+\.\d+\.\d+$/);
    }
  });

  /** Limits are fixed by the spec. */
  it('limits match the spec', () => {
    /** The workflow text limit is 20000 characters. */
    expect(CI_WORKFLOW_MAX_CHARS).toBe(20000);
    /** The result file limit is 256 KiB. */
    expect(CI_RESULT_MAX_BYTES).toBe(256 * 1024);
    /** A refresh fetches at most 30 runs. */
    expect(CI_RUNS_PER_REFRESH).toBe(30);
    /** A runs page holds 50 entries. */
    expect(CI_RUNS_PAGE_SIZE).toBe(50);
  });

  /** AC-136: per-route rate limits. */
  it('AC-136 rate limits per minute', () => {
    /** Each route has its own per-minute limit, with install the strictest. */
    expect(CI_RATE_LIMITS).toEqual({
      repoCheck: { max: 30, timeWindow: '1 minute' },
      preview: { max: 30, timeWindow: '1 minute' },
      zip: { max: 30, timeWindow: '1 minute' },
      install: { max: 5, timeWindow: '1 minute' },
      refresh: { max: 6, timeWindow: '1 minute' },
    });
  });
});

describe('githubFailureOf', () => {
  /** An error carrying a known reason is classified. */
  it('reads reason and retry_at from details', () => {
    const err = Object.assign(new Error('slow down'), {
      details: { reason: 'rate_limited', retry_at: '2026-12-18T10:00:00.000Z' },
    });
    /** A known reason, retry time and message are all carried into the failure. */
    expect(githubFailureOf(err)).toEqual({
      reason: 'rate_limited',
      retryAt: '2026-12-18T10:00:00.000Z',
      message: 'slow down',
    });
  });

  /** A reason without retry_at gives a null retryAt. */
  it('returns null retryAt when absent', () => {
    const err = Object.assign(new Error('gone'), { details: { reason: 'not_found' } });
    /** A missing retry_at becomes a null retryAt. */
    expect(githubFailureOf(err)?.retryAt).toBeNull();
  });

  /** Errors without a known reason are not GitHub failures. */
  it('returns null without a known details.reason', () => {
    /** A plain Error without details is not a GitHub failure. */
    expect(githubFailureOf(new Error('x'))).toBeNull();
    /** An unknown reason is not a GitHub failure. */
    expect(githubFailureOf({ details: { reason: 'weird' } })).toBeNull();
    /** Null details are not a GitHub failure. */
    expect(githubFailureOf({ details: null })).toBeNull();
    /** A non-object error is not a GitHub failure. */
    expect(githubFailureOf('boom')).toBeNull();
    /** A null error is not a GitHub failure. */
    expect(githubFailureOf(null)).toBeNull();
  });
});
