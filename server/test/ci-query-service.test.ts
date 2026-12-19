import { describe, expect, it } from 'vitest';
import type { CiExportedVersion } from '@devdigest/shared';
import { CiQueryService } from '../src/modules/ci/application/query-service.js';
import type { CiStore } from '../src/modules/ci/application/ports.js';
import { buildExportFiles, toExportedVersion } from '../src/modules/ci/domain/bundle.js';
import { encodeCursor } from '../src/modules/ci/domain/runs-query.js';
import type {
  CiAgentConfig,
  CiRunRecord,
  CiRunsFilter,
  CiSkillForExport,
  InstallationRecord,
  RunnerBundle,
} from '../src/modules/ci/domain/types.js';

const WS = 'ws-1';
const NOW = new Date('2026-12-18T12:00:00.000Z');
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const AGENT: CiAgentConfig = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Reviewer',
  enabled: true,
  provider: 'openrouter',
  model: 'vendor/model-x',
  systemPrompt: 'Be careful.',
  strategy: 'auto',
  ciFailOn: 'critical',
  version: 3,
};
const SKILLS: CiSkillForExport[] = [{ name: 'Lint', version: 1, text: 'lint body' }];
const RUNNER: RunnerBundle = { available: true, files: [{ path: 'index.js', bytes: enc('main') }] };
const OPTIONS = { postAs: 'github_review', triggers: ['opened', 'synchronize'] } as const;

/**
 * Builds the exported version of the baseline agent.
 *
 * @param skills Skills at export time.
 * @returns The exported version.
 */
function exported(skills: CiSkillForExport[] = SKILLS): CiExportedVersion {
  return toExportedVersion(buildExportFiles({ agent: AGENT, skills, runner: RUNNER, options: OPTIONS }), {
    exportedAt: '2026-12-01T00:00:00.000Z',
    agentVersion: 3,
    options: OPTIONS,
  });
}

/**
 * Builds an installation record.
 *
 * @param versions Its exported versions.
 * @returns The record.
 */
function installation(versions: CiExportedVersion[]): InstallationRecord {
  return {
    id: 'inst-1',
    workspaceId: WS,
    agentId: AGENT.id,
    repo: 'acme/api',
    githubRepoId: 7,
    targetType: 'gha',
    baseBranch: 'main',
    branch: 'devdigest/ci',
    prNumber: 1,
    prUrl: 'https://github.com/acme/api/pull/1',
    status: 'active',
    postAs: 'github_review',
    triggers: ['opened', 'synchronize'],
    agentVersion: 3,
    workflowVersion: 1,
    openrouterSecret: 'set',
    installedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    lastRefreshedAt: null,
    exportedVersions: versions,
  };
}

/**
 * Builds a stored CI run.
 *
 * @param over Fields to override.
 * @returns The run record.
 */
function runRecord(over: Partial<CiRunRecord> = {}): CiRunRecord {
  return {
    id: 'r1',
    ingestedAt: '2026-12-18T00:00:00.000Z',
    ciInstallationId: 'inst-1',
    agentId: AGENT.id,
    agentRunId: null,
    agentName: 'Stored name',
    repo: 'acme/api',
    githubRepoId: 7,
    githubRunId: 100,
    runAttempt: 1,
    prNumber: 5,
    prTitle: 'T',
    headSha: 'a'.repeat(40),
    ranAt: '2026-12-17T00:00:00.000Z',
    status: 'succeeded',
    verdict: 'COMMENT',
    verification: 'verified',
    reason: null,
    findingsCount: 2,
    blockers: 0,
    critical: 0,
    warning: 1,
    suggestion: 1,
    costUsd: 0.5,
    durationMs: 2500,
    tokensIn: 1,
    tokensOut: 2,
    provider: 'openrouter',
    model: 'm',
    agentVersion: 3,
    runnerVersion: '1',
    runnerDigest: null,
    skillVersions: null,
    githubUrl: 'https://github.com/acme/api/actions/runs/100',
    source: 'gha',
    ...over,
  };
}

interface Setup {
  service: CiQueryService;
  filters: CiRunsFilter[];
}

/**
 * Builds the service over in-memory fakes.
 *
 * @param opts Agent, installations, runs and runner overrides.
 * @returns The service and the filters the store received.
 */
function setup(
  opts: {
    agent?: CiAgentConfig | undefined;
    installations?: InstallationRecord[];
    runs?: CiRunRecord[];
    next?: { ranAt: string | null; githubRunId: number } | null;
    runner?: RunnerBundle;
    skills?: CiSkillForExport[];
    hasRuns?: boolean;
  } = {},
): Setup {
  const filters: CiRunsFilter[] = [];
  const agent = 'agent' in opts ? opts.agent : AGENT;
  const store = {
    installationsOfAgent: async () => opts.installations ?? [],
    lastRunsOfInstallations: async () => new Map((opts.runs ?? []).slice(0, 1).map((r) => [r.ciInstallationId ?? '', r])),
    listRuns: async (_ws: string, filter: CiRunsFilter) => {
      filters.push(filter);
      return { items: opts.runs ?? [], next: opts.next ?? null };
    },
    hasRuns: async () => opts.hasRuns ?? (opts.runs ?? []).length > 0,
    hasInstallations: async () => (opts.installations ?? []).length > 0,
  } as unknown as CiStore;
  const service = new CiQueryService({
    store,
    agents: {
      get: async (ws, id) => (ws === WS && agent && agent.id === id ? agent : undefined),
      namesOf: async (_ws, ids) => new Map(ids.filter((i) => i === AGENT.id).map((i) => [i, 'Current name'])),
    },
    skills: { forAgent: async () => opts.skills ?? SKILLS },
    runner: { read: async () => opts.runner ?? RUNNER },
    now: () => NOW,
  });
  return { service, filters };
}

describe('CiQueryService.agentState', () => {
  it('AC-135 returns 404 for an agent of another workspace', async () => {
    /** Unknown agent is a NotFoundError. */
    await expect(setup().service.agentState('other-ws', AGENT.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('AC-4 reports a disabled agent as not exportable', async () => {
    const state = await setup({ agent: { ...AGENT, enabled: false } }).service.agentState(WS, AGENT.id);
    /** Disabled agent carries agent_disabled. */
    expect(state).toMatchObject({ exportable: false, not_exportable_reason: 'agent_disabled' });
  });

  it('AC-5 reports a non-openrouter provider as not exportable', async () => {
    const state = await setup({ agent: { ...AGENT, provider: 'openai' } }).service.agentState(WS, AGENT.id);
    /** Provider other than openrouter carries provider_not_supported. */
    expect(state).toMatchObject({ exportable: false, not_exportable_reason: 'provider_not_supported' });
  });

  it('AC-124 and AC-127 return installations with the last run', async () => {
    const state = await setup({ installations: [installation([exported()])], runs: [runRecord()] }).service.agentState(
      WS,
      AGENT.id,
    );
    /** Version numbers and the installation row come from the store. */
    expect(state).toMatchObject({ agent_version: 3, workflow_version: 1, exportable: true, runner_available: true });
    /** The last run is mapped with duration in seconds. */
    expect(state.installations[0]).toMatchObject({ repo: 'acme/api', last_run: { github_run_id: 100, duration_s: 2.5 } });
  });

  it('AC-129 is up to date when nothing changed and stale after a skill edit', async () => {
    const inst = installation([exported()]);
    const fresh = await setup({ installations: [inst] }).service.agentState(WS, AGENT.id);
    /** Same skills and runner match the exported version. */
    expect(fresh.installations[0]?.up_to_date).toBe(true);
    const stale = await setup({
      installations: [inst],
      skills: [{ name: 'Lint', version: 2, text: 'new body' }],
    }).service.agentState(WS, AGENT.id);
    /** A changed skill makes it out of date. */
    expect(stale.installations[0]?.up_to_date).toBe(false);
  });

  it('AC-130 reports unknown freshness when the runner is not built', async () => {
    const state = await setup({
      installations: [installation([exported()])],
      runner: { available: false, files: [] },
    }).service.agentState(WS, AGENT.id);
    /** Unavailable runner gives null. */
    expect(state.runner_available).toBe(false);
    /** an unbuilt runner leaves freshness unknown (null), not stale */
    expect(state.installations[0]?.up_to_date).toBeNull();
  });
});

describe('CiQueryService.runs', () => {
  const base = { range: 'all' as const, limit: 50 };

  it('AC-160 turns the range into a since bound from the fixed now', async () => {
    const { service, filters } = setup({ runs: [runRecord()] });
    await service.runs(WS, { ...base, range: '24h' });
    /** 24h before the fixed now. */
    expect(filters[0]?.since).toBe('2026-12-17T12:00:00.000Z');
  });

  it('AC-116 passes the filters and AC-104 returns a next cursor', async () => {
    const next = { ranAt: '2026-12-17T00:00:00.000Z', githubRunId: 100 };
    const { service, filters } = setup({ runs: [runRecord()], next });
    const page = await service.runs(WS, { ...base, agent_id: AGENT.id, repo: 'acme/api', status: 'completed' });
    /** Filters reach the store. */
    expect(filters[0]).toMatchObject({ agentId: AGENT.id, repo: 'acme/api', status: 'completed', since: null });
    /** The cursor is encoded and flags are set. */
    expect(page.next_cursor).toBe(encodeCursor(next));
    /** the page flags tell whether the workspace has runs and installations */
    expect(page).toMatchObject({ workspace_has_runs: true, workspace_has_installations: false });
  });

  it('AC-135 returns 404 for a foreign agent_id (D16)', async () => {
    /** Foreign agent filter is NotFound. */
    await expect(setup().service.runs(WS, { ...base, agent_id: '22222222-2222-4222-8222-222222222222' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('returns 422 for a malformed cursor', async () => {
    /** Malformed cursor is a ValidationError. */
    await expect(setup().service.runs(WS, { ...base, cursor: '!!!' })).rejects.toMatchObject({ statusCode: 422 });
  });

  it('AC-109 uses the current agent name, else the stored name for a deleted agent', async () => {
    const page = await setup({
      runs: [runRecord(), runRecord({ id: 'r2', agentId: null, githubRunId: 101 })],
    }).service.runs(WS, base);
    /** Existing agent shows its current name. */
    expect(page.items[0]?.agent).toBe('Current name');
    /** Deleted agent keeps the stored name. */
    expect(page.items[1]?.agent).toBe('Stored name');
  });

  it('AC-161 reports runs exist when the filtered page is empty', async () => {
    const store = setup({ runs: [], hasRuns: true });
    const page = await store.service.runs(WS, { ...base, repo: 'x/y' });
    /** Empty page, no runs in this fake. */
    expect(page.items).toEqual([]);
    /** an empty filtered page has no next cursor */
    expect(page.next_cursor).toBeNull();
    /** an empty filtered page still reports that the workspace has runs */
    expect(page.workspace_has_runs).toBe(true);
  });
});
