import type { FastifyInstance } from 'fastify';

/**
 * Export-to-CI routes (http ring). Intentionally empty stub: it exists so the module
 * registry entry `ci` is in place before the parallel worktrees start. SPEC-07
 * worktree B owns this file and fills in the routes; it registers none yet.
 *
 * @param _app Encapsulated Fastify instance for this module.
 * @returns Resolves immediately; no route is registered.
 */
export default async function ciRoutes(_app: FastifyInstance): Promise<void> {
  /** No routes yet. */
}
