import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiFailure } from '../../src/application/ports.js';
import type { ToolContext } from '../../src/application/tool.js';
import { getConventionsTool } from '../../src/tools/get-conventions.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';
import { convention, repo } from '../fixtures/api-responses.js';

/** Test-only schema of the tool data (the data guarantee; tools register no outputSchema). */
const outputShape = {
  repo: z.string(),
  last_scan_at: z.string().nullable(),
  total_accepted: z.number(),
  total_pending: z.number(),
  conventions: z.array(
    z.object({
      rule: z.string(),
      source: z.string(),
      confidence: z.number(),
      accepted: z.boolean().optional(),
    }),
  ),
  has_more: z.boolean(),
  truncated_by_budget: z.boolean().optional(),
};

const WEB = 'http://localhost:3000';

function context(api: FakeApi): ToolContext {
  const fake = createFakeClock();
  const noop = (): void => undefined;
  return {
    api,
    config: { apiUrl: 'http://localhost:3001', webUrl: WEB, runTimeoutMs: 600_000 },
    clock: fake.clock,
    sleep: fake.sleep,
    progress: { report: noop },
    signal: new AbortController().signal,
    logger: { info: noop, warn: noop, error: noop },
  };
}

function setup(): FakeApi {
  const api = createFakeApi();
  api.repos = [repo({ id: 'repo-1', full_name: 'acme/payments-api' })];
  return api;
}

const defaults = { include_pending: false, limit: 30 };

describe('get_conventions', () => {
  it('returns accepted conventions sorted by confidence with rounded values', async () => {
    const api = setup();
    api.conventionList = {
      last_scan_at: '2026-11-20T10:00:00.000Z',
      candidates: [
        convention({ id: 'a', rule: 'Low', confidence: 0.5, evidence_path: 'a.ts' }),
        convention({ id: 'b', rule: 'High', confidence: 0.91234, evidence_path: 'b.ts' }),
        convention({ id: 'c', rule: 'Pending', confidence: 0.99, accepted: false }),
      ],
    };
    const outcome = await getConventionsTool.handler({ repo: 'ACME/Payments-API', ...defaults }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(outcome.data).toEqual({
      repo: 'acme/payments-api',
      last_scan_at: '2026-11-20T10:00:00.000Z',
      total_accepted: 2,
      total_pending: 1,
      conventions: [
        { rule: 'High', source: 'b.ts', confidence: 0.91 },
        { rule: 'Low', source: 'a.ts', confidence: 0.5 },
      ],
      has_more: false,
    });
    expect(api.calls.some((c) => (c.method as string) === 'extract')).toBe(false);
  });

  it('includes pending ones, marked, when asked', async () => {
    const api = setup();
    api.conventionList = {
      last_scan_at: null,
      candidates: [convention({ id: 'a' }), convention({ id: 'b', accepted: false, confidence: 0.3 })],
    };
    const outcome = await getConventionsTool.handler(
      { repo: 'acme/payments-api', include_pending: true, limit: 30 },
      context(api),
    );
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    const items = outcome.data.conventions as { accepted?: boolean }[];
    expect(items.map((i) => i.accepted)).toEqual([true, false]);
  });

  it('applies limit and reports has_more', async () => {
    const api = setup();
    api.conventionList = {
      last_scan_at: null,
      candidates: Array.from({ length: 5 }, (_, i) => convention({ id: `c${i}`, confidence: 0.9 - i / 10 })),
    };
    const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', include_pending: false, limit: 2 }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(outcome.data.conventions as unknown[]).toHaveLength(2);
    expect(outcome.data.has_more).toBe(true);
    expect(outcome.data.truncated_by_budget).toBeUndefined();
  });

  it('cuts by the 20000-character budget and flags it', async () => {
    const api = setup();
    api.conventionList = {
      last_scan_at: null,
      candidates: Array.from({ length: 100 }, (_, i) =>
        convention({ id: `c${i}`, rule: 'r'.repeat(300), evidence_path: `src/${'p'.repeat(100)}/${i}.ts`, confidence: 0.99 - i / 1000 }),
      ),
    };
    const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', include_pending: false, limit: 100 }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(JSON.stringify(outcome.data).length).toBeLessThanOrEqual(20_000);
    expect((outcome.data.conventions as unknown[]).length).toBeLessThan(100);
    expect(outcome.data.has_more).toBe(true);
    expect(outcome.data.truncated_by_budget).toBe(true);
  });

  it('truncates a long rule to 300 characters', async () => {
    const api = setup();
    api.conventionList = { last_scan_at: null, candidates: [convention({ rule: `a\n${'x'.repeat(400)}` })] };
    const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', ...defaults }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    const rule = (outcome.data.conventions as { rule: string }[])[0]?.rule ?? '';
    expect(rule.length).toBe(300);
  });

  it('explains how to extract when there are no conventions at all', async () => {
    const api = setup();
    const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', ...defaults }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(outcome.next).toContain(`Conventions page of ${WEB}`);
    expect(outcome.next).not.toMatch(/POST|[/]extract/);
    expect(api.methodsCalled()).toEqual(['listRepos', 'conventions']);
  });

  it('points at pending ones when none are accepted', async () => {
    const api = setup();
    api.conventionList = { last_scan_at: null, candidates: [convention({ accepted: false }), convention({ id: '2', accepted: false })] };
    const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', ...defaults }, context(api));
    if (outcome.kind !== 'ok') throw new Error('expected ok');
    expect(outcome.next).toContain('2 pending; pass include_pending=true');
    expect(outcome.data.conventions).toEqual([]);
  });

  it('returns repo_not_connected with the connected repos listed', async () => {
    const api = setup();
    const outcome = await getConventionsTool.handler({ repo: 'nope/nope', ...defaults }, context(api));
    expect(outcome).toMatchObject({ kind: 'error', code: 'repo_not_connected' });
    if (outcome.kind === 'error') expect(outcome.next).toContain('acme/payments-api');
    expect(api.methodsCalled()).toEqual(['listRepos']);
  });

  it('returns invalid_arguments for a malformed repo', async () => {
    const outcome = await getConventionsTool.handler({ repo: 'bad', ...defaults }, context(setup()));
    expect(outcome).toMatchObject({ kind: 'error', code: 'invalid_arguments' });
  });

  it('returns api_unreachable when the API is down', async () => {
    const api = setup();
    api.failures.listRepos = [new ApiFailure({ kind: 'unreachable', route: 'GET /repos' })];
    expect(await getConventionsTool.handler({ repo: 'acme/payments-api', ...defaults }, context(api))).toMatchObject({
      kind: 'error',
      code: 'api_unreachable',
    });
    const api2 = setup();
    api2.failures.conventions = [new ApiFailure({ kind: 'unreachable', route: 'GET /repos/:id/conventions' })];
    expect(await getConventionsTool.handler({ repo: 'acme/payments-api', ...defaults }, context(api2))).toMatchObject({
      kind: 'error',
      code: 'api_unreachable',
    });
  });

  it('every ok data parses with outputShape; input is flat and bounded', async () => {
    const empty = setup();
    const filled = setup();
    filled.conventionList = { last_scan_at: '2026-11-20T10:00:00.000Z', candidates: [convention(), convention({ id: '2', accepted: false })] };
    for (const [api, include] of [[empty, false], [filled, false], [filled, true]] as const) {
      const outcome = await getConventionsTool.handler({ repo: 'acme/payments-api', include_pending: include, limit: 30 }, context(api));
      if (outcome.kind !== 'ok') throw new Error('expected ok');
      expect(z.object(outputShape).safeParse(outcome.data).success).toBe(true);
    }
    const schema = z.toJSONSchema(z.object(getConventionsTool.inputShape), { io: 'input' }) as unknown as {
      required?: string[];
      properties: { limit: { minimum: number; maximum: number }; include_pending: { type: string } };
    };
    expect(schema.required).toEqual(['repo']);
    expect(schema.properties.limit).toMatchObject({ minimum: 1, maximum: 100 });
    expect(schema.properties.include_pending.type).toBe('boolean');
    expect(getConventionsTool.description.length).toBeLessThanOrEqual(300);
  });
});
