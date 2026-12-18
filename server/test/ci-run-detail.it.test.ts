import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { RunDetail, type CiResultArtifact } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { CI_WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import { agentRunWrite, ciRunWrite, ciTrace } from '../src/modules/ci/domain/run-rows.js';
import type { InstallationRecord, WorkflowRunMeta } from '../src/modules/ci/domain/types.js';
import { DrizzleCiStore } from '../src/modules/ci/infrastructure/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[ci-run-detail] Docker not available, skipping integration tests.');
}

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const GITHUB_RUN_ID = 880001;
const HEAD_SHA = 'f'.repeat(40);

/**
 * `GET /runs/:id` for a run ingested from CI (AC-146, AC-147). It is the guard for the review
 * detail route: a CI run has no review, no PR and no `reviews` or `findings` rows.
 */
d('GET /runs/:id of a CI run (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let agentId: string;
  let runId: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    workspaceId = (await seed(db)).workspaceId;
    agentId = (
      await db
        .insert(t.agents)
        .values({ workspaceId, name: 'CiDetailAgent', provider: 'openrouter', model: 'vendor/model-x', systemPrompt: 'p' })
        .returning()
    )[0]!.id;

    const run: WorkflowRunMeta = {
      id: GITHUB_RUN_ID,
      attempt: 1,
      status: 'completed',
      conclusion: 'success',
      event: 'pull_request',
      path: CI_WORKFLOW_PATH,
      headSha: HEAD_SHA,
      headRepoId: 77,
      repoId: 77,
      pullNumbers: [5],
      displayTitle: 'Add feature',
      htmlUrl: `https://github.com/acme/api/actions/runs/${GITHUB_RUN_ID}`,
      startedAt: '2026-12-10T10:00:00.000Z',
      createdAt: '2026-12-10T10:00:00.000Z',
    };
    const artifact: CiResultArtifact = {
      schema_version: 2,
      findings_count: 2,
      critical: 1,
      warning: 1,
      suggestion: 0,
      cost_usd: 0.01,
      duration_ms: 1000,
      agent: 'CiDetailAgent',
      version: '1.0.0',
      pr_number: 5,
      repo: 'acme/api',
      repo_id: 77,
      head_sha: HEAD_SHA,
      run_id: GITHUB_RUN_ID,
      run_attempt: 1,
      verdict: 'COMMENT',
      blockers: 0,
      gate_triggered: false,
      ci_fail_on: 'critical',
      provider: 'openrouter',
      model: 'vendor/model-x',
      agent_version: 3,
      skill_versions: {},
      tokens_in: 10,
      tokens_out: 5,
      score: 80,
      grounding: 'ok',
    };
    const store = new DrizzleCiStore(db);
    const saved = await store.saveInstall(workspaceId, {
      agentId,
      repo: 'acme/api',
      githubRepoId: 77,
      baseBranch: 'main',
      prNumber: 5,
      prUrl: 'https://github.com/acme/api/pull/5',
      postAs: 'github_review',
      triggers: ['opened', 'synchronize'],
      agentVersion: 3,
      workflowVersion: 1,
      exportedVersion: {
        exported_at: '2026-12-01T00:00:00.000Z',
        agent_version: 3,
        workflow_version: 1,
        post_as: 'github_review',
        triggers: ['opened', 'synchronize'],
        runner_digest: 'd'.repeat(64),
        generated_workflow_blob_sha: 'a'.repeat(40),
        manifest_path: '.devdigest/agents/x.yaml',
        files: [],
      },
      now: '2026-12-01T00:00:00.000Z',
    });
    const installation: Pick<InstallationRecord, 'id' | 'agentId' | 'repo' | 'githubRepoId'> = saved;
    runId = await store.insertCiAgentRun(workspaceId, agentRunWrite(artifact, installation, run));
    await store.saveCiTrace(
      runId,
      ciTrace({ artifact, installation, run, version: { runner_digest: 'd'.repeat(64), workflow_version: 1 } }),
    );
    await store.replaceRun(
      workspaceId,
      ciRunWrite({
        run,
        installation: { ...installation, id: installation.id },
        installationAgentName: 'CiDetailAgent',
        outcome: {
          kind: 'verified',
          artifact,
          version: {
            exported_at: '2026-12-01T00:00:00.000Z',
            agent_version: 3,
            workflow_version: 1,
            post_as: 'github_review',
            triggers: ['opened', 'synchronize'],
            runner_digest: 'd'.repeat(64),
            generated_workflow_blob_sha: 'a'.repeat(40),
            manifest_path: '.devdigest/agents/x.yaml',
            files: [],
          },
          deleteAgentRunId: null,
        },
        agentRunId: runId,
      }),
    );
  });

  afterAll(async () => {
    await pg?.stop();
  });

  function appWith() {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        ...offlineOverrides({ openai: new MockLLMProvider('openai', { structured: {} }) }),
      },
    });
  }

  it('AC-146 returns 200, done, no review and null PR fields', async () => {
    const app = await appWith();
    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    /** Behavioral contract: a CI run is readable through the run detail route. */
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.status).toBe('done');
    expect(body.agent_name).toBe('CiDetailAgent');
    /** Behavioral contract: a CI run has no review and no pull request fields. */
    expect(body.review).toBeNull();
    expect(body.pr_id).toBeNull();
    expect(body.repo_full_name).toBeNull();
    expect(body.pr_number).toBeNull();
    await app.close();
  });

  it('AC-147 writes no reviews or findings rows and the agent run has no pr_id', async () => {
    const db = pg.handle.db;
    /** Behavioral contract: ingesting a CI run creates no review rows. */
    expect(await db.select().from(t.reviews).where(eq(t.reviews.runId, runId))).toHaveLength(0);
    expect(await db.select().from(t.reviews).where(eq(t.reviews.agentId, agentId))).toHaveLength(0);
    const [agentRun] = await db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    /** Behavioral contract: the agent run is a CI run without a PR. */
    expect(agentRun!.source).toBe('ci');
    expect(agentRun!.prId).toBeNull();
    /** Behavioral contract: findings exist only under reviews, so none hang off this CI agent (the seed review is not counted). */
    expect(
      await db.select().from(t.findings).innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id)).where(eq(t.reviews.agentId, agentId)),
    ).toHaveLength(0);
  });
});
