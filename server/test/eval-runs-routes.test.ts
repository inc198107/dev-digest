import { describe, it, expect, afterEach } from 'vitest';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import runsRoutes from '../src/modules/eval/http/runs-routes.js';
import { EVAL_RUN_START_RATE_LIMIT } from '../src/modules/eval/constants.js';

const RECORD = {
  id: 'run-1',
  agent_id: 'a1',
  status: 'running',
  ran_at: '2026-01-15T10:00:00.000Z',
  finished_at: null,
  cases_total: 1,
  cases_done: 0,
  agent_version: 1,
  model: 'm',
  config_hash: 'h',
  dataset_fingerprint: 'd',
  metrics: {
    recall: null,
    precision: null,
    citation_accuracy: null,
    reviewed_recall: null,
    reviewed_precision: null,
    cases_passed: 0,
    cases_failed: 0,
    cases_error: 0,
    invalid_citations: 0,
    near_misses: 0,
    unlabelled: 0,
    pairs_total: 0,
    pairs_reviewed: 0,
    duration_ms: null,
    cost_usd: null,
  },
};

/** Every app built by `bare`, closed in `afterEach` so a failing assertion cannot leak it. */
const apps: Awaited<ReturnType<typeof bare>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

const AGENT_ID = '11111111-1111-4111-8111-111111111111';

/**
 * @param withRateLimit Register `@fastify/rate-limit` (non-global) before the routes.
 * @param onRoute Receives the `config.rateLimit` of every route registered.
 * @returns A bare Fastify instance with the runs routes over a fake container.
 */
async function bare(withRateLimit: boolean, onRoute?: (url: string, limit: unknown) => void) {
  const app = Fastify();
  apps.push(app);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  /** Mirrors the fallback branch of the central handler in `app.ts` for non-AppError errors. */
  app.setErrorHandler((err: { statusCode?: number; message?: string }, _req, reply) => {
    reply
      .status(err.statusCode ?? 500)
      .send({ error: { code: 'internal_error', message: err.message ?? 'Internal error' } });
  });
  if (onRoute) {
    app.addHook('onRoute', (route) => {
      onRoute(`${String(route.method)} ${route.url}`, (route.config as { rateLimit?: unknown } | undefined)?.rateLimit);
    });
  }
  if (withRateLimit) await app.register(rateLimit, { global: false });
  app.decorate('container', {
    auth: {
      currentUser: async () => ({ id: 'u1' }),
      currentWorkspace: async () => ({ id: 'w1' }),
    },
    evalRunsService: { start: async () => RECORD },
  } as never);
  await app.register(runsRoutes);
  await app.ready();
  return app;
}

describe('eval runs routes (bare Fastify)', () => {
  it('SPEC-05 AC-72 the start route declares a limit of 5 per minute', async () => {
    const limits = new Map<string, unknown>();
    const app = await bare(false, (url, limit) => limits.set(url, limit));

    /** The literal on the route equals the constant and the contract: max 5, one minute. */
    expect(limits.get('POST /agents/:id/eval-runs')).toEqual({ max: 5, timeWindow: '1 minute' });
    /** The exported constant used elsewhere has the same 5 per minute limit as the route (AC-72). */
    expect(EVAL_RUN_START_RATE_LIMIT).toEqual({ max: 5, timeWindow: '1 minute' });
  });

  it('SPEC-05 AC-72 the sixth start within a minute answers 429 with an error message, the first five 202', async () => {
    const app = await bare(true);
    const statuses: number[] = [];
    let last: { error?: { message?: string } } = {};
    for (let i = 0; i < 6; i++) {
      const res = await app.inject({ method: 'POST', url: `/agents/${AGENT_ID}/eval-runs` });
      statuses.push(res.statusCode);
      last = res.json();
    }

    /** Five accepted starts, then the limiter. */
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
    /** The 429 response carries a string error message in the envelope (AC-72). */
    expect(typeof last.error?.message).toBe('string');
  });
});
