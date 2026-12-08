import Fastify, { type RouteOptions } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import rateLimit from '@fastify/rate-limit';
import type { ContextDocumentList } from '@devdigest/shared';
import { afterEach, describe, expect, it } from 'vitest';
import projectContextRoutes from '../src/modules/project-context/routes.js';
import { CONTEXT_RATE_LIMIT, CONTEXT_SAVE_RATE_LIMIT } from '../src/modules/project-context/schemas.js';

const REPO_ID = '11111111-1111-4111-8111-111111111111';

let app: ReturnType<typeof Fastify> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Registers the project-context routes on a bare Fastify instance (no DB, no plugins) and records
 * the per-route `config.rateLimit` of every route.
 * @returns `"METHOD url"` → the route's rate-limit config (undefined when it has none).
 */
async function routeRateLimits(): Promise<Map<string, unknown>> {
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('container', { projectContextService: {} } as never);
  const limits = new Map<string, unknown>();
  app.addHook('onRoute', (route: RouteOptions) => {
    const config = route.config as { rateLimit?: unknown } | undefined;
    limits.set(`${String(route.method)} ${route.url}`, config?.rateLimit);
  });
  await app.register(projectContextRoutes);
  await app.ready();
  return limits;
}

describe('project context routes', () => {
  it('puts a per-route rate limit on the disk-reading list, document and save routes', async () => {
    const limits = await routeRateLimits();
    expect(limits.get('GET /repos/:id/context')).toEqual(CONTEXT_RATE_LIMIT);
    expect(limits.get('GET /repos/:id/context/document')).toEqual(CONTEXT_RATE_LIMIT);
    expect(limits.get('PUT /agents/:id/context')).toEqual(CONTEXT_SAVE_RATE_LIMIT);
    expect(limits.get('PUT /skills/:id/context')).toEqual(CONTEXT_SAVE_RATE_LIMIT);
  });

  it('SPEC-04 AC-11: the rescan route carries the literal 30 per minute limit', async () => {
    const limits = await routeRateLimits();
    expect(limits.get('POST /repos/:id/context/reindex')).toEqual({ max: 30, timeWindow: '1 minute' });
  });

  it('SPEC-04 AC-11: answers 429 to the 31st rescan within a minute', async () => {
    const fixture: ContextDocumentList = {
      state: 'no_clone',
      folders: ['specs', 'docs', 'insights'],
      documents: [],
      truncated: false,
      total_tokens: 0,
      generated_at: '2026-01-02T03:04:05.000Z',
    };
    app = Fastify();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await app.register(rateLimit, { global: false });
    app.decorate('container', {
      auth: { currentUser: async () => ({ id: 'u1' }), currentWorkspace: async () => ({ id: 'w1' }) },
      projectContextService: { listDocuments: async () => fixture },
    } as never);
    await app.register(projectContextRoutes);
    await app.ready();

    const url = `/repos/${REPO_ID}/context/reindex`;
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      statuses.push((await app.inject({ method: 'POST', url })).statusCode);
    }
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});
