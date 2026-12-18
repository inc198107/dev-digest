import { describe, it, expect } from 'vitest';
import {
  classifyRunRequest,
  exceedsAgentCap,
  needsMultiAgentRun,
  MAX_AGENTS_PER_RUN,
  MAX_PARALLEL_AGENTS,
} from '../src/modules/reviews/domain/run-request.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const R = '33333333-3333-4333-8333-333333333333';

describe('reviews run-request domain', () => {
  /** AC-7: none of the three selectors is invalid; `all: false` counts as not set. */
  it('SPEC-06 AC-7 empty body and all:false are invalid', () => {
    /** A body with no agent selector at all is rejected as invalid, so a review never starts with an unknown target (AC-7). */
    expect(classifyRunRequest({})).toEqual({ kind: 'invalid', reason: 'none_or_many' });
    /** `all: false` is the same as not setting it, so it does not count as a selector (AC-7). */
    expect(classifyRunRequest({ all: false })).toEqual({ kind: 'invalid', reason: 'none_or_many' });
  });

  /** AC-7: two or three selectors are invalid. */
  it('SPEC-06 AC-7 two or three selectors are invalid', () => {
    /** agentId together with agentIds is ambiguous and invalid (AC-7). */
    expect(classifyRunRequest({ agentId: A, agentIds: [B] }).kind).toBe('invalid');
    /** agentId together with all is ambiguous and invalid (AC-7). */
    expect(classifyRunRequest({ agentId: A, all: true }).kind).toBe('invalid');
    /** agentIds together with all is ambiguous and invalid (AC-7). */
    expect(classifyRunRequest({ agentIds: [A], all: true }).kind).toBe('invalid');
    /** All three selectors at once are invalid with the same none_or_many reason (AC-7). */
    expect(classifyRunRequest({ agentId: A, agentIds: [B], all: true })).toEqual({
      kind: 'invalid',
      reason: 'none_or_many',
    });
  });

  /** AC-7: exactly one selector resolves to its kind. */
  it('SPEC-06 AC-7 one selector resolves', () => {
    /** A lone agentId resolves to a single-agent run for that agent (AC-7). */
    expect(classifyRunRequest({ agentId: A })).toEqual({ kind: 'single', agentId: A });
    /** A lone all:true resolves to a run of every agent (AC-7). */
    expect(classifyRunRequest({ all: true })).toEqual({ kind: 'all' });
    /** A list of agent ids resolves to a list run in the given order; `all: false` does not conflict and retryOf defaults to null (AC-7). */
    expect(classifyRunRequest({ agentIds: [A, B], all: false })).toEqual({
      kind: 'list',
      agentIds: [A, B],
      retryOf: null,
    });
  });

  /** AC-12: retryOf without agentIds is invalid, whatever else is set. */
  it('SPEC-06 AC-12 retryOf with agentId, all or alone is invalid', () => {
    const bad = { kind: 'invalid', reason: 'retry_without_list' };
    /** retryOf is only meaningful with agentIds, so combining it with agentId is rejected as retry_without_list (AC-12). */
    expect(classifyRunRequest({ agentId: A, retryOf: R })).toEqual(bad);
    /** retryOf combined with all is rejected as retry_without_list (AC-12). */
    expect(classifyRunRequest({ all: true, retryOf: R })).toEqual(bad);
    /** retryOf alone leaves no selector, so the missing-selector reason wins over the retry reason (AC-12). */
    expect(classifyRunRequest({ retryOf: R })).toEqual({ kind: 'invalid', reason: 'none_or_many' });
  });

  /** AC-14: retryOf with agentIds is a list carrying the retry id. */
  it('SPEC-06 AC-14 agentIds with retryOf keeps the retry id', () => {
    /** A retry carries the id of the run it retries, so the new parent can link back to it (AC-14). */
    expect(classifyRunRequest({ agentIds: [A], retryOf: R })).toEqual({
      kind: 'list',
      agentIds: [A],
      retryOf: R,
    });
  });

  /** AC-2, AC-4, AC-14: a parent row is needed for 2+ agents or any retry. */
  it('SPEC-06 AC-2 AC-4 AC-14 needsMultiAgentRun', () => {
    /** A plain single-agent run needs no multi-agent parent row (AC-2). */
    expect(needsMultiAgentRun(1, null)).toBe(false);
    /** Two or more agents need a multi-agent parent row to group them (AC-4). */
    expect(needsMultiAgentRun(2, null)).toBe(true);
    /** A retry always gets a parent row, even for one agent, so the retry link has somewhere to live (AC-14). */
    expect(needsMultiAgentRun(1, R)).toBe(true);
  });

  /** AC-9: eight agents are allowed, nine are not. */
  it('SPEC-06 AC-9 cap is 8', () => {
    /** One request may name at most 8 agents (AC-9). */
    expect(MAX_AGENTS_PER_RUN).toBe(8);
    /** At most 4 agents run concurrently; the rest queue (AC-18). */
    expect(MAX_PARALLEL_AGENTS).toBe(4);
    /** Exactly 8 agents is within the cap (AC-9 boundary). */
    expect(exceedsAgentCap(8)).toBe(false);
    /** 9 agents is over the cap and must be rejected (AC-9 boundary). */
    expect(exceedsAgentCap(9)).toBe(true);
  });
});
