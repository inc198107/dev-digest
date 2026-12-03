import type { BlastRadius } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { BLAST_LOG_EVENT, BLAST_LOG_MESSAGE_INDEX, BLAST_LOG_MESSAGE_SCAN } from './constants.js';
import { toBlastRadius } from './domain.js';
import type { BlastContext, BlastIntelSource, BlastPullSource } from './ports.js';

/** Narrow dependencies of the blast use case. */
export interface BlastServiceDeps {
  pulls: BlastPullSource;
  intel: BlastIntelSource;
  /** Clock in epoch milliseconds, injected so the use case stays deterministic. */
  now: () => number;
}

/**
 * Blast-radius use case (application ring): the PR's files, one facade read, a pure mapping.
 * No LLM and no parsing here; the facade reads the persistent index.
 */
export class BlastService {
  constructor(private readonly deps: BlastServiceDeps) {}

  /**
   * Builds the blast map of a pull request and writes one info line about how it was read.
   * The facade is called exactly once, also for an empty file list.
   *
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Per-call context with the request logger.
   * @returns The blast map in the shared contract shape.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async get(workspaceId: string, prId: string, ctx: BlastContext): Promise<BlastRadius> {
    const { pulls, intel, now } = this.deps;
    const startedAt = now();
    const pull = await pulls.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const files = [...new Set(await pulls.getChangedFiles(pull.id))];
    const read = await intel.getBlastRadius(pull.repoId, files);
    const blast = toBlastRadius(read);

    ctx.log.info(
      {
        event: BLAST_LOG_EVENT,
        pr_id: pull.id,
        repo_id: pull.repoId,
        files: files.length,
        source: read.source,
        degraded: blast.degraded,
        reason: blast.reason,
        indexed_sha: blast.indexed_sha,
        symbols: blast.totals.symbols,
        callers: blast.totals.callers,
        endpoints: blast.totals.endpoints,
        crons: blast.totals.crons,
        duration_ms: now() - startedAt,
      },
      read.source === 'scan' ? BLAST_LOG_MESSAGE_SCAN : BLAST_LOG_MESSAGE_INDEX,
    );
    return blast;
  }
}
