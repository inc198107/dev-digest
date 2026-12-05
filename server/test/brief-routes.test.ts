import Fastify, { type RouteOptions } from 'fastify';
import { serializerCompiler, validatorCompiler, hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import briefRoutes from '../src/modules/brief/routes.js';
import { BRIEF_RATE_LIMIT } from '../src/modules/brief/constants.js';
import type { StoredBrief } from '../src/modules/brief/ports.js';

const PR = '11111111-1111-4111-8111-111111111111';

let app: ReturnType<typeof Fastify> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Registers the brief routes on a bare Fastify instance with a stub container and records the
 * per-route rate limit and the counters of the fake dependencies.
 * @returns The app, the recorded limits and the counters.
 */
async function build() {
  const counters = { modelResolves: 0, modelCalls: 0, replace: 0 };
  let stored: StoredBrief | undefined;
  const llm: LLMProvider = {
    id: 'openrouter',
    listModels: async () => [],
    complete: async () => {
      throw new Error('unused');
    },
    embed: async () => [],
    completeStructured: async <T>(_req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
      counters.modelCalls += 1;
      return {
        data: { summary: 's', risks: [], review_focus: [] } as unknown as T,
        model: 'm',
        tokensIn: 5,
        tokensOut: 5,
        costUsd: null,
        raw: '',
        attempts: 1,
      };
    },
  };
  const container = {
    auth: {
      currentUser: async () => ({ id: 'u' }),
      currentWorkspace: async () => ({ id: 'ws' }),
    },
    briefPullSource: {
      getPull: async (_ws: string, id: string) =>
        id === PR ? { id: PR, repoId: 'r', number: 1, title: 't', body: null, headSha: 'h' } : undefined,
      getFiles: async () => [],
      currentHeadSha: async () => 'h',
    },
    briefIntentSource: { get: async () => undefined },
    briefBlastSource: {
      get: async () => {
        throw new Error('no blast');
      },
    },
    briefRoleOf: () => 'core',
    projectContextForRepo: { collect: async () => ({ documents: [], skipped: [] }) },
    briefStore: {
      get: async () => (stored ? { kind: 'ok' as const, record: stored } : undefined),
      replace: async (_ws: string, _id: string, rec: StoredBrief) => {
        counters.replace += 1;
        stored = rec;
      },
    },
    briefLlm: async () => {
      counters.modelResolves += 1;
      return { llm, model: 'm' };
    },
    contextTokenizer: { count: (t: string) => Math.ceil(t.length / 4) },
  };
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((err, _req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      void reply.status(422).send({ error: { code: 'validation_error' } });
      return;
    }
    void reply.status((err as { statusCode?: number }).statusCode ?? 500).send({ error: { message: err.message } });
  });
  app.decorate('container', container as never);
  const limits = new Map<string, unknown>();
  app.addHook('onRoute', (route: RouteOptions) => {
    const config = route.config as { rateLimit?: unknown } | undefined;
    limits.set(`${String(route.method)} ${route.url}`, config?.rateLimit);
  });
  await app.register(briefRoutes);
  await app.ready();
  return { app, limits, counters };
}

describe('brief routes', () => {
  it('rate limits POST to 5 per minute and leaves GET unlimited (AC-19)', async () => {
    const { limits } = await build();
    expect(limits.get('POST /pulls/:id/brief')).toEqual({ max: 5, timeWindow: '1 minute' });
    expect(limits.get('POST /pulls/:id/brief')).toEqual(BRIEF_RATE_LIMIT);
    expect(limits.get('GET /pulls/:id/brief')).toBeUndefined();
  });

  it('answers 422 for a non-UUID id on both routes (AC-25)', async () => {
    const { app } = await build();
    expect((await app.inject({ method: 'GET', url: '/pulls/nope/brief' })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/pulls/nope/brief' })).statusCode).toBe(422);
  });

  it('GET only reads and POST only generates (AC-26)', async () => {
    const { app, counters } = await build();
    const get = await app.inject({ method: 'GET', url: `/pulls/${PR}/brief` });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toEqual({ brief: null, generating: false });
    expect(counters.modelResolves).toBe(0);
    expect(counters.modelCalls).toBe(0);

    const post = await app.inject({ method: 'POST', url: `/pulls/${PR}/brief` });
    expect(post.statusCode).toBe(200);
    expect(post.json().pr_id).toBe(PR);
    expect(counters.modelCalls).toBe(1);
    expect(counters.replace).toBe(1);

    const again = await app.inject({ method: 'GET', url: `/pulls/${PR}/brief` });
    expect(again.json().brief.stale).toBe(false);
    expect(counters.modelCalls).toBe(1);
  });

  it('answers 404 for an unknown PR', async () => {
    const { app } = await build();
    const res = await app.inject({ method: 'GET', url: '/pulls/22222222-2222-4222-8222-222222222222/brief' });
    expect(res.statusCode).toBe(404);
  });
});
