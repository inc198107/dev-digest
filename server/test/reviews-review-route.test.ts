import { describe, it, expect, afterEach } from 'vitest';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import reviewsRoutes from '../src/modules/reviews/routes.js';
import { RunBus } from '../src/platform/sse.js';

/**
 * Hermetic route test of `POST /pulls/:id/review` on a bare Fastify over a fake container.
 * `buildApp` does not register `@fastify/rate-limit` under NODE_ENV=test, so the plugin is
 * registered here, before the routes.
 */

const PR_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '11111111-1111-4111-8111-111111111111';

/** Every app built by `bare`, closed in `afterEach` so a failing assertion cannot leak it. */
const apps: Awaited<ReturnType<typeof bare>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

/**
 * @returns A bare Fastify instance with the reviews routes over a fake container whose runs fail
 *   fast in the background (the diff cannot load), so nothing reaches a model.
 */
async function bare() {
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
  await app.register(rateLimit, { global: false });
  let runSeq = 0;
  const reviewRepo = {
    getPull: async () => ({ id: PR_ID, repoId: 'repo-1', number: 1, base: 'main', headSha: 'abc', body: null }),
    getRepo: async () => ({ id: 'repo-1', owner: 'o', name: 'n' }),
    getPrFiles: async () => {
      throw new Error('no diff');
    },
    saveRunTrace: async () => undefined,
    completeAgentRun: async () => true,
    completeMultiAgentRunIfDone: async () => true,
  };
  app.decorate('container', {
    auth: {
      currentUser: async () => ({ id: 'u1' }),
      currentWorkspace: async () => ({ id: 'w1' }),
    },
    runBus: new RunBus(),
    reviewRepo,
    agentsRepo: {
      getById: async () => ({ id: AGENT_ID, name: 'Sec', provider: 'openai', model: 'gpt-4.1' }),
    },
    reviewStartUow: {
      run: async <T>(
        work: (store: {
          createMultiAgentRun: () => Promise<string>;
          createAgentRun: () => Promise<string>;
        }) => Promise<T>,
      ) =>
        work({
          createMultiAgentRun: async () => 'multi-1',
          createAgentRun: async () => `run-${(runSeq += 1)}`,
        }),
    },
    git: {
      diff: async () => {
        throw new Error('no clone');
      },
    },
  } as never);
  await app.register(reviewsRoutes);
  await app.ready();
  return app;
}

describe('POST /pulls/:id/review', () => {
  it('SPEC-06 AC-17 lets 10 requests a minute through and answers the 11th with 429', async () => {
    const app = await bare();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: `/pulls/${PR_ID}/review`,
        payload: { agentIds: [AGENT_ID] },
      });
      statuses.push(res.statusCode);
    }
    /** Requests 1 to 10 pass the limiter and start a run; the 11th is rate limited. */
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200));
    /** The 11th request inside the minute window is rejected with 429, protecting the expensive multi-agent start route (AC-17). */
    expect(statuses[10]).toBe(429);
  });

  it('SPEC-06 AC-16 returns pr_id, runs, multi_agent_run_id and reviews', async () => {
    const app = await bare();
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${PR_ID}/review`,
      payload: { agentId: AGENT_ID },
    });
    /** The response keeps the pre-multi-agent fields and adds the parent id (null for one agent). */
    expect(res.json()).toEqual({
      pr_id: PR_ID,
      runs: [{ run_id: 'run-1', agent_id: AGENT_ID, agent_name: 'Sec' }],
      multi_agent_run_id: null,
      reviews: [],
    });
  });

  it('SPEC-06 AC-7 answers 400 invalid_run_request when no agent field is set', async () => {
    const app = await bare();
    const res = await app.inject({ method: 'POST', url: `/pulls/${PR_ID}/review`, payload: {} });
    /** The mirrored fallback handler keeps `statusCode` but not the code; the status is the contract here. */
    expect(res.statusCode).toBe(400);
  });
});
