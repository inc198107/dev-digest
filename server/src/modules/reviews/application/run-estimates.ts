import type { AgentRunEstimate } from '@devdigest/shared';
import { estimateFromRuns } from '../domain/run-estimates.js';
import type { RecentRunsReader } from './multi-agent-ports.js';

/** How many recent runs an estimate looks at (AC-47). */
export const ESTIMATE_SAMPLE_SIZE = 10;

/** Narrow dependencies of {@link RunEstimatesService}. */
export interface RunEstimatesDeps {
  store: RecentRunsReader;
}

/** Use case: one estimate per agent of the workspace (SPEC-06 AC-46 to AC-49). */
export class RunEstimatesService {
  constructor(private readonly deps: RunEstimatesDeps) {}

  /**
   * @param workspaceId Tenant scope.
   * @returns One estimate for every agent, disabled ones included, over its last 10 done,
   *   local runs on its current model; no model call.
   */
  async list(workspaceId: string): Promise<AgentRunEstimate[]> {
    const agents = await this.deps.store.agentsWithModel(workspaceId);
    const runs = await this.deps.store.lastDoneLocalRuns(workspaceId, agents, ESTIMATE_SAMPLE_SIZE);
    return agents.map((a) => estimateFromRuns(a.agentId, a.model, runs.get(a.agentId) ?? []));
  }
}
