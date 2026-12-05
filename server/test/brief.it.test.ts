/**
 * PR brief (GET/POST /pulls/:id/brief) against a real Postgres (Testcontainers). Own repo and PR,
 * the seed is only read for the workspace. The model is a counting fake; no GitHub, no network.
 * Covers the empty state, generate-then-read with one model call, staleness, a failing generation
 * leaving the row untouched, 404/422 and workspace scoping, a corrupt stored row, one model call
 * over HTTP on an invalid output (no repair), and the provider wiring of `briefLlm` (X2).
 * Gated on Docker like the other integration tests.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { PrBriefRecord, PrBriefState } from '@devdigest/shared';
import type {
  CompletionRequest,
  CompletionResult,
  LLMProvider,
  ModelInfo,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockSecretsProvider } from '../src/adapters/mocks.js';
import { SingleAttemptLlm } from '../src/adapters/llm/single-attempt.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[brief] Docker not available, skipping integration tests.');
}

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const HEAD_SHA = 'aaaa1111';
const UNKNOWN_ID = '3f2b8c1e-5d4a-4c7b-9e6f-1a2b3c4d5e6f';
const PATCH = '@@ -1,2 +1,3 @@\n const a = 1;\n+const b = 2;\n const c = 3;';

/** A valid model output that references the fixture file. */
const VALID_OUTPUT = {
  summary: 'Adds a constant to the app entry point.',
  risks: [
    {
      kind: 'config',
      title: 'New constant',
      explanation: 'A new constant changes module state.',
      severity: 'low',
      file_refs: ['src/app.ts'],
    },
  ],
  review_focus: [{ file: 'src/app.ts', line: 2, reason: 'The added constant.' }],
};

type Mode = 'ok' | 'throw' | 'invalid';

/**
 * Counting fake of the OpenRouter provider. In `invalid` mode it emulates a provider with a repair
 * loop: it would answer again (validly) when the request allows retries, so the number of calls it
 * sees proves whether a retry was requested.
 */
class FakeOpenRouter implements LLMProvider {
  readonly id = 'openrouter' as const;
  mode: Mode = 'ok';
  requests: StructuredRequest<unknown>[] = [];

  async listModels(): Promise<ModelInfo[]> {
    return [];
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return { text: '', model: req.model, tokensIn: 0, tokensOut: 0, costUsd: null };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.requests.push(req as StructuredRequest<unknown>);
    if (this.mode === 'throw') throw new Error('upstream exploded');
    const schema = req.schema as z.ZodType<T>;
    if (this.mode === 'invalid') {
      const attempts = (req.maxRetries ?? 2) + 1;
      for (let i = 1; i <= attempts; i++) {
        const candidate = i === 1 ? { summary: 42 } : VALID_OUTPUT;
        const parsed = schema.safeParse(candidate);
        if (parsed.success) return this.result(req, parsed.data, i);
      }
      return this.result(req, { summary: 42 } as unknown as T, 1);
    }
    return this.result(req, schema.parse(VALID_OUTPUT), 1);
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }

  private result<T>(req: StructuredRequest<T>, data: T, attempts: number): StructuredResult<T> {
    return {
      data,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(data),
      attempts,
    };
  }
}

d('PR brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let wiringApp: FastifyInstance;
  const llm = new FakeOpenRouter();
  let workspaceId: string;
  let repoId: string;
  let prId: string;
  let otherWsPrId: string;

  const get = (id: string) => app.inject({ method: 'GET', url: `/pulls/${id}/brief` });
  const post = (id: string) => app.inject({ method: 'POST', url: `/pulls/${id}/brief` });

  /** @returns The stored `pr_brief.json` of the fixture PR, or undefined. */
  async function storedJson(): Promise<unknown> {
    const rows = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    return rows[0]?.json;
  }

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    app = await buildApp({
      config: config(),
      db,
      overrides: { llm: { openrouter: llm }, secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'sk-test' }) },
    });
    wiringApp = await buildApp({
      config: config(),
      db,
      overrides: { secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'sk-test' }) },
    });

    const [seeded] = await db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    workspaceId = seeded!.workspaceId;

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'brief', name: 'fixture', fullName: 'brief/fixture' })
      .returning();
    repoId = repo!.id;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 1,
        title: 'Add a constant',
        author: 'dev',
        branch: 'feat',
        base: 'main',
        headSha: HEAD_SHA,
        status: 'open',
      })
      .returning();
    prId = pr!.id;
    await db.insert(t.prFiles).values({ prId, path: 'src/app.ts', additions: 1, deletions: 0, patch: PATCH });

    const [otherWs] = await db.insert(t.workspaces).values({ name: 'brief-other-ws' }).returning();
    const [otherRepo] = await db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'other', name: 'brief', fullName: 'other/brief' })
      .returning();
    const [otherPr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: otherWs!.id,
        repoId: otherRepo!.id,
        number: 9,
        title: 'Hidden',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'ff',
        status: 'open',
      })
      .returning();
    otherWsPrId = otherPr!.id;
  });

  afterAll(async () => {
    await app?.close();
    await wiringApp?.close();
    await pg?.stop();
  });

  it('GET without a stored brief answers { brief: null, generating: false } and makes no model call', async () => {
    const res = await get(prId);
    expect(res.statusCode).toBe(200);
    expect(PrBriefState.safeParse(res.json()).success).toBe(true);
    expect(res.json()).toEqual({ brief: null, generating: false });
    expect(llm.requests).toHaveLength(0);
  });

  it('POST generates a brief that satisfies PrBriefRecord; GET returns the same record; one model call in total', async () => {
    const res = await post(prId);
    expect(res.statusCode).toBe(200);
    const record = PrBriefRecord.parse(res.json());
    expect(record.pr_id).toBe(prId);
    expect(record.head_sha).toBe(HEAD_SHA);
    expect(record.stale).toBe(false);
    expect(record.model).toBe('deepseek/deepseek-v4-flash');
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.maxRetries).toBe(0);

    const [pull] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
    expect(record.head_sha).toBe(pull!.headSha);

    const read = await get(prId);
    expect(read.statusCode).toBe(200);
    expect(read.json().brief).toEqual(record);
    expect(read.json().generating).toBe(false);
    expect(llm.requests).toHaveLength(1);
  });

  it('GET reports stale: true after the PR head moves', async () => {
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'bbbb2222' }).where(eq(t.pullRequests.id, prId));
    const res = await get(prId);
    expect(res.statusCode).toBe(200);
    expect(res.json().brief.stale).toBe(true);
    expect(res.json().brief.head_sha).toBe(HEAD_SHA);
  });

  it('a failing generation answers 502 and leaves the stored row unchanged', async () => {
    const before = await storedJson();
    llm.mode = 'throw';
    try {
      const res = await post(prId);
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe('external_service_error');
    } finally {
      llm.mode = 'ok';
    }
    expect(await storedJson()).toEqual(before);
  });

  it('answers 404 for an unknown PR and for a PR of another workspace, 422 for a malformed id', async () => {
    for (const id of [UNKNOWN_ID, otherWsPrId]) {
      const g = await get(id);
      expect(g.statusCode).toBe(404);
      expect(g.json().error.code).toBe('not_found');
      const p = await post(id);
      expect(p.statusCode).toBe(404);
      expect(p.json().error.code).toBe('not_found');
    }
    const g = await get('not-a-uuid');
    expect(g.statusCode).toBe(422);
    expect(g.json().error.code).toBe('validation_error');
    const p = await post('not-a-uuid');
    expect(p.statusCode).toBe(422);
    expect(p.json().error.code).toBe('validation_error');
  });

  it('a corrupt stored row reads as brief: null and the next successful POST replaces it', async () => {
    await pg.handle.db.update(t.prBrief).set({ json: { garbage: true } }).where(eq(t.prBrief.prId, prId));
    const res = await get(prId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null, generating: false });

    const posted = await post(prId);
    expect(posted.statusCode).toBe(200);
    const record = PrBriefRecord.parse(posted.json());
    expect(record.head_sha).toBe('bbbb2222');
    expect(record.stale).toBe(false);
    const after = await get(prId);
    expect(after.json().brief).toEqual(record);
    expect(await storedJson()).toEqual({ ...record, stale: undefined });
  });

  it('an invalid model output is one model call over HTTP (no repair) and answers 502', async () => {
    const before = await storedJson();
    llm.requests.length = 0;
    llm.mode = 'invalid';
    try {
      const res = await post(prId);
      expect(res.statusCode).toBe(502);
    } finally {
      llm.mode = 'ok';
    }
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.maxRetries).toBe(0);
    expect(await storedJson()).toEqual(before);
  });

  it('briefLlm without overrides builds a single-attempt OpenRouter provider with the 120 s timeout', async () => {
    const { llm: built, model } = await wiringApp.container.briefLlm(workspaceId);
    expect(built).toBeInstanceOf(SingleAttemptLlm);
    const single = built as SingleAttemptLlm;
    expect(single.id).toBe('openrouter');
    expect(single.timeoutMs).toBe(120_000);
    expect(model).toBe('deepseek/deepseek-v4-flash');
  });
});
