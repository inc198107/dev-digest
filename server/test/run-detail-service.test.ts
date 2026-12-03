import { describe, it, expect } from 'vitest';
import type { RunDetail } from '@devdigest/shared';
import { RunDetailService } from '../src/modules/reviews/service.js';
import type { RunDetailReader } from '../src/modules/reviews/ports.js';
import { NotFoundError } from '../src/platform/errors.js';

const DETAIL: RunDetail = {
  run_id: 'r1',
  agent_id: 'a1',
  agent_name: 'Sec',
  provider: 'openai',
  model: 'gpt-4.1',
  status: 'done',
  error: null,
  duration_ms: 10,
  tokens_in: 1,
  tokens_out: 2,
  findings_count: 0,
  grounding: null,
  ran_at: null,
  score: 100,
  blockers: 0,
  cost_usd: null,
  pr_id: 'p1',
  repo_full_name: 'acme/payments-api',
  pr_number: 482,
  review: null,
};

function fakeReader(found: RunDetail | null) {
  const calls: Array<[string, string]> = [];
  const reader: RunDetailReader = {
    async getRunDetail(workspaceId, runId) {
      calls.push([workspaceId, runId]);
      return found;
    },
  };
  return { reader, calls };
}

describe('RunDetailService', () => {
  it('returns the run detail and scopes the read by workspace', async () => {
    const { reader, calls } = fakeReader(DETAIL);
    const res = await new RunDetailService({ reader }).getRunDetail('ws', 'r1');
    expect(res).toEqual(DETAIL);
    expect(calls).toEqual([['ws', 'r1']]);
  });

  it('throws NotFoundError when the run is absent in the workspace', async () => {
    const { reader } = fakeReader(null);
    await expect(new RunDetailService({ reader }).getRunDetail('ws', 'r1')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
