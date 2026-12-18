import { describe, it, expect } from 'vitest';
import { RunEstimatesService } from '../src/modules/reviews/application/run-estimates.js';
import type { AgentModel, RecentRunsReader } from '../src/modules/reviews/application/multi-agent-ports.js';
import type { EstimateRun } from '../src/modules/reviews/domain/run-estimates.js';

/** Hermetic tests of the run estimates use case over a fake reader (SPEC-06 AC-46..AC-49). */

/**
 * @param agents The agents the fake knows.
 * @param runs Past runs by agent id.
 * @returns A fake reader that records the requested limit.
 */
function fake(agents: AgentModel[], runs: Record<string, EstimateRun[]>) {
  const calls: { pairs: readonly AgentModel[]; limit: number }[] = [];
  const store: RecentRunsReader = {
    agentsWithModel: async () => agents,
    lastDoneLocalRuns: async (_ws, pairs, limit) => {
      calls.push({ pairs, limit });
      return new Map(Object.entries(runs));
    },
  };
  return { store, calls };
}

describe('SPEC-06 run estimates', () => {
  it('SPEC-06 AC-46 AC-49 there is one estimate per agent, null medians without runs', async () => {
    const { store } = fake(
      [
        { agentId: 'a1', model: 'm1' },
        { agentId: 'a2', model: 'm2' },
      ],
      { a1: [{ duration_ms: 1000, cost_usd: 0.1 }] },
    );
    const list = await new RunEstimatesService({ store }).list('w1');
    /** every agent gets a row, an agent without runs has sample_size 0 and null medians */
    expect(list).toEqual([
      { agent_id: 'a1', model: 'm1', sample_size: 1, median_duration_ms: 1000, median_cost_usd: 0.1 },
      { agent_id: 'a2', model: 'm2', sample_size: 0, median_duration_ms: null, median_cost_usd: null },
    ]);
  });

  it('SPEC-06 AC-47 AC-48 the median of an even sample is the rounded mean of the middle two', async () => {
    const { store, calls } = fake([{ agentId: 'a1', model: 'm1' }], {
      a1: [
        { duration_ms: 1000, cost_usd: 0.1 },
        { duration_ms: 2001, cost_usd: 0.3 },
        { duration_ms: 9000, cost_usd: null },
        { duration_ms: 10, cost_usd: 0.2 },
      ],
    });
    const [row] = await new RunEstimatesService({ store }).list('w1');
    /** the duration median is rounded (1000 and 2001 give 1500.5, rounded to 1501) */
    expect(row?.median_duration_ms).toBe(1501);
    /** the cost median ignores unknown costs */
    expect(row?.median_cost_usd).toBeCloseTo(0.2);
    /** the sample is the last 10 runs of the agent's current model */
    expect(calls[0]).toEqual({ pairs: [{ agentId: 'a1', model: 'm1' }], limit: 10 });
  });
});
