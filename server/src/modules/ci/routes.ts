import type { FastifyInstance } from 'fastify';
import { CiExportService } from './application/export-service.js';
import { CiQueryService } from './application/query-service.js';
import { CiRefreshService } from './application/refresh-service.js';
import ciExportRoutes from './http/export-routes.js';
import ciRunsRoutes from './http/runs-routes.js';

/**
 * Export-to-CI module plugin (http ring). Builds the three use cases once from the container
 * ports, because the export service keeps the in-flight install set and the refresh service the
 * per-workspace chain in memory, then registers both route plugins with them.
 *
 * @param app Fastify instance of the module registry.
 * @returns Resolves when the sub-plugins are registered.
 */
export default async function ciRoutes(app: FastifyInstance): Promise<void> {
  const ports = app.container.ciPorts;
  const exportService = new CiExportService({
    store: ports.store,
    uow: ports.uow,
    agents: ports.agents,
    skills: ports.skills,
    runner: ports.runner,
    github: ports.github,
    zip: ports.zip,
    now: ports.now,
  });
  const refreshService = new CiRefreshService({
    store: ports.store,
    uow: ports.uow,
    agents: ports.agents,
    github: ports.github,
    artifacts: ports.artifacts,
    now: ports.now,
  });
  const queryService = new CiQueryService({
    store: ports.store,
    agents: ports.agents,
    skills: ports.skills,
    runner: ports.runner,
    now: ports.now,
  });
  await app.register(ciExportRoutes, { exportService, queryService });
  await app.register(ciRunsRoutes, { refreshService, queryService });
}
