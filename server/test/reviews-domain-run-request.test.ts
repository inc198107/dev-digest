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
    expect(classifyRunRequest({})).toEqual({ kind: 'invalid', reason: 'none_or_many' });
    expect(classifyRunRequest({ all: false })).toEqual({ kind: 'invalid', reason: 'none_or_many' });
  });

  /** AC-7: two or three selectors are invalid. */
  it('SPEC-06 AC-7 two or three selectors are invalid', () => {
    expect(classifyRunRequest({ agentId: A, agentIds: [B] }).kind).toBe('invalid');
    expect(classifyRunRequest({ agentId: A, all: true }).kind).toBe('invalid');
    expect(classifyRunRequest({ agentIds: [A], all: true }).kind).toBe('invalid');
    expect(classifyRunRequest({ agentId: A, agentIds: [B], all: true })).toEqual({
      kind: 'invalid',
      reason: 'none_or_many',
    });
  });

  /** AC-7: exactly one selector resolves to its kind. */
  it('SPEC-06 AC-7 one selector resolves', () => {
    expect(classifyRunRequest({ agentId: A })).toEqual({ kind: 'single', agentId: A });
    expect(classifyRunRequest({ all: true })).toEqual({ kind: 'all' });
    expect(classifyRunRequest({ agentIds: [A, B], all: false })).toEqual({
      kind: 'list',
      agentIds: [A, B],
      retryOf: null,
    });
  });

  /** AC-12: retryOf without agentIds is invalid, whatever else is set. */
  it('SPEC-06 AC-12 retryOf with agentId, all or alone is invalid', () => {
    const bad = { kind: 'invalid', reason: 'retry_without_list' };
    expect(classifyRunRequest({ agentId: A, retryOf: R })).toEqual(bad);
    expect(classifyRunRequest({ all: true, retryOf: R })).toEqual(bad);
    expect(classifyRunRequest({ retryOf: R })).toEqual({ kind: 'invalid', reason: 'none_or_many' });
  });

  /** AC-14: retryOf with agentIds is a list carrying the retry id. */
  it('SPEC-06 AC-14 agentIds with retryOf keeps the retry id', () => {
    expect(classifyRunRequest({ agentIds: [A], retryOf: R })).toEqual({
      kind: 'list',
      agentIds: [A],
      retryOf: R,
    });
  });

  /** AC-2, AC-4, AC-14: a parent row is needed for 2+ agents or any retry. */
  it('SPEC-06 AC-2 AC-4 AC-14 needsMultiAgentRun', () => {
    expect(needsMultiAgentRun(1, null)).toBe(false);
    expect(needsMultiAgentRun(2, null)).toBe(true);
    expect(needsMultiAgentRun(1, R)).toBe(true);
  });

  /** AC-9: eight agents are allowed, nine are not. */
  it('SPEC-06 AC-9 cap is 8', () => {
    expect(MAX_AGENTS_PER_RUN).toBe(8);
    expect(MAX_PARALLEL_AGENTS).toBe(4);
    expect(exceedsAgentCap(8)).toBe(false);
    expect(exceedsAgentCap(9)).toBe(true);
  });
});
