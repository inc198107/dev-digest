import {
  ApiFailure,
  type ActiveRunView,
  type AgentView,
  type BlastRadiusView,
  type CallOptions,
  type ConventionListView,
  type DevDigestApi,
  type PrBriefStateView,
  type PullLookupView,
  type RepoView,
  type ReviewView,
  type RunView,
  type StartedRunView,
} from '../../src/application/ports.js';

/** Method names of {@link DevDigestApi}. */
export type ApiMethod = keyof DevDigestApi;

/** One recorded call. */
export interface RecordedCall {
  readonly method: ApiMethod;
  readonly args: readonly unknown[];
}

/** In-memory, programmable {@link DevDigestApi}. Mutate the public fields to set up a scenario. */
export interface FakeApi extends DevDigestApi {
  agents: AgentView[];
  repos: RepoView[];
  /** Synced PRs, matched by repo full name (case-insensitive) and number. */
  pulls: PullLookupView[];
  /** PRs that become visible after `syncRepoPulls` is called for their repo id. */
  pullsAfterSync: PullLookupView[];
  active: ActiveRunView[];
  reviews: ReviewView[];
  conventionList: ConventionListView;
  /** Map returned by `blastRadius`. */
  blastMap: BlastRadiusView;
  /** State returned by `prBrief`; no brief and no generation by default. */
  briefState: PrBriefStateView;
  /** Responses of successive `getRun` calls; the last one repeats. */
  runSequence: RunView[];
  /** Run returned by `startReview`. */
  started: StartedRunView;
  /** Failures thrown by the next call(s) of a method, consumed in order. */
  failures: Partial<Record<ApiMethod, ApiFailure[]>>;
  readonly calls: RecordedCall[];
  /** @returns the names of the methods called, in order */
  methodsCalled(): ApiMethod[];
}

/**
 * Creates a fake API with empty data.
 * @returns the fake
 */
export function createFakeApi(): FakeApi {
  const calls: RecordedCall[] = [];
  let runCursor = 0;

  const fake: FakeApi = {
    agents: [],
    repos: [],
    pulls: [],
    pullsAfterSync: [],
    active: [],
    reviews: [],
    conventionList: { candidates: [], last_scan_at: null },
    blastMap: {
      changed_symbols: [],
      downstream: [],
      summary: '',
      totals: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
      degraded: false,
      reason: null,
      indexed_sha: null,
      limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    },
    briefState: { brief: null, generating: false },
    runSequence: [],
    started: { run_id: 'run-1', agent_id: 'agent-1', agent_name: 'Security Reviewer' },
    failures: {},
    calls,
    methodsCalled: () => calls.map((c) => c.method),

    async listAgents(o?: CallOptions) {
      enter('listAgents', [o]);
      return fake.agents;
    },
    async listRepos(o?: CallOptions) {
      enter('listRepos', [o]);
      return fake.repos;
    },
    async lookupPull(repo: string, number: number, o?: CallOptions) {
      enter('lookupPull', [repo, number, o]);
      const connected = fake.repos.find((r) => r.full_name.toLowerCase() === repo.toLowerCase());
      if (!connected) {
        throw new ApiFailure({ kind: 'not_found', route: 'GET /pulls/lookup', status: 404, reason: 'repo_not_connected' });
      }
      const found = fake.pulls.find(
        (p) => p.repo_full_name.toLowerCase() === repo.toLowerCase() && p.number === number,
      );
      if (!found) {
        throw new ApiFailure({
          kind: 'not_found',
          route: 'GET /pulls/lookup',
          status: 404,
          reason: 'pr_not_synced',
          repoId: connected.id,
        });
      }
      return found;
    },
    async syncRepoPulls(repoId: string, o?: CallOptions) {
      enter('syncRepoPulls', [repoId, o]);
      fake.pulls.push(...fake.pullsAfterSync.filter((p) => p.repo_id === repoId));
      fake.pullsAfterSync = fake.pullsAfterSync.filter((p) => p.repo_id !== repoId);
    },
    async loadPullDetail(prId: string, o?: CallOptions) {
      enter('loadPullDetail', [prId, o]);
    },
    async activeRuns(prId: string, o?: CallOptions) {
      enter('activeRuns', [prId, o]);
      return fake.active;
    },
    async startReview(prId: string, agentId: string, o?: CallOptions) {
      enter('startReview', [prId, agentId, o]);
      return fake.started;
    },
    async getRun(runId: string, o?: CallOptions) {
      enter('getRun', [runId, o]);
      const run = fake.runSequence[Math.min(runCursor, fake.runSequence.length - 1)];
      runCursor += 1;
      if (!run) throw new ApiFailure({ kind: 'not_found', route: 'GET /runs/:id', status: 404, apiMessage: 'Run not found' });
      return run;
    },
    async reviewsForPull(prId: string, o?: CallOptions) {
      enter('reviewsForPull', [prId, o]);
      return fake.reviews;
    },
    async conventions(repoId: string, o?: CallOptions) {
      enter('conventions', [repoId, o]);
      return fake.conventionList;
    },
    async blastRadius(prId: string, o?: CallOptions) {
      enter('blastRadius', [prId, o]);
      return fake.blastMap;
    },
    async prBrief(prId: string, o?: CallOptions) {
      enter('prBrief', [prId, o]);
      return fake.briefState;
    },
  };

  /**
   * Records the call and throws a queued failure, if any.
   * @param method Method name.
   * @param args Call arguments.
   */
  function enter(method: ApiMethod, args: readonly unknown[]): void {
    calls.push({ method, args });
    const failure = fake.failures[method]?.shift();
    if (failure) throw failure;
  }

  return fake;
}
