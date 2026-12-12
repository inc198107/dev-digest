import type { FastifyInstance } from 'fastify';
import evalCasesRoutes from './http/cases-routes.js';

/**
 * Eval module plugin: registers the cases routes (T13 adds the runs routes here).
 *
 * @param app Fastify instance of the module registry.
 * @returns Resolves when the sub-plugins are registered.
 */
export default async function evalRoutes(app: FastifyInstance): Promise<void> {
  await app.register(evalCasesRoutes);
}
