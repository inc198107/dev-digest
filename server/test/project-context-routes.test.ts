import Fastify, { type RouteOptions } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import projectContextRoutes from '../src/modules/project-context/routes.js';
import { CONTEXT_RATE_LIMIT, CONTEXT_SAVE_RATE_LIMIT } from '../src/modules/project-context/schemas.js';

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
});
