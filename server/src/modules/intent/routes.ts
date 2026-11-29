import type { FastifyInstance } from 'fastify';

/**
 * Intent routes (http ring). Placeholder: T6 adds GET /pulls/:id/intent and the recompute route.
 *
 * @param appBase Encapsulated Fastify instance for this module.
 * @returns Resolves when the routes are registered.
 */
export default async function intentRoutes(appBase: FastifyInstance): Promise<void> {
  void appBase;
}
