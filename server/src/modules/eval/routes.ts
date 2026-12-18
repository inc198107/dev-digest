import type { FastifyInstance } from 'fastify';
import evalCasesRoutes from './http/cases-routes.js';
import evalRunsRoutes from './http/runs-routes.js';

/**
 * Eval module plugin: registers the cases routes and the runs routes.
 *
 * @param app Fastify instance of the module registry.
 * @returns Resolves when the sub-plugins are registered.
 */
export default async function evalRoutes(app: FastifyInstance): Promise<void> {
  await app.register(evalCasesRoutes);
  await app.register(evalRunsRoutes);
}
