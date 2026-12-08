import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { AgentContext, ContextDocumentList, SkillContext } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

/**
 * Project context over HTTP against real Postgres and a real temp clone directory: the document
 * list and preview, workspace scoping, attachment replacement (order, validation, versions),
 * the "used by" count and the cascade on delete.
 */

const A = 'docs/a.md';
const B = 'docs/specs/b.md';
const C = 'Specs/C.MD';
const BIG = 'docs/big.md';
const BIN = 'docs/bin.md';

d('project context routes (Postgres)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof makeApp>>;
  let workspaceId: string;
  let cloneDir: string;
  let repoId: string;
  let seedRepoId: string;

  /**
   * @returns The API over the test database.
   */
  function makeApp() {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }) },
    });
  }

  /**
   * @param rel Repo-relative path.
   * @param content File content.
   */
  async function put(rel: string, content: string | Buffer): Promise<void> {
    const full = join(cloneDir, ...rel.split('/'));
    await mkdir(join(full, '..'), { recursive: true });
    await writeFile(full, content);
  }

  let seq = 0;
  /**
   * @param name Agent name prefix.
   * @returns The created agent.
   */
  async function newAgent(name: string): Promise<{ id: string; version: number }> {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `${name}-${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.', repo_intel: false },
    });
    return res.json() as { id: string; version: number };
  }

  /**
   * @param name Skill name prefix.
   * @returns The created skill.
   */
  async function newSkill(name: string): Promise<{ id: string; version: number }> {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `${name}-${seq++}`, description: 'Flag things.', type: 'custom', body: 'Flag things.' },
    });
    return res.json() as { id: string; version: number };
  }

  /**
   * @param kind `agents` or `skills`.
   * @param id Owner id.
   * @param paths Paths to store.
   * @param repo Repo id.
   * @returns The PUT response.
   */
  function putContext(kind: 'agents' | 'skills', id: string, paths: string[], repo = repoId) {
    return app.inject({ method: 'PUT', url: `/${kind}/${id}/context`, payload: { repo_id: repo, paths } });
  }

  /**
   * @param kind `agents` or `skills`.
   * @param id Owner id.
   * @param repo Repo id.
   * @returns The GET response.
   */
  function getContextOf(kind: 'agents' | 'skills', id: string, repo = repoId) {
    return app.inject({ method: 'GET', url: `/${kind}/${id}/context?repo_id=${repo}` });
  }

  /**
   * @param repo Repo id.
   * @returns The parsed document list of the repo.
   */
  async function list(repo = repoId): Promise<ContextDocumentList> {
    return (await app.inject({ method: 'GET', url: `/repos/${repo}/context` })).json() as ContextDocumentList;
  }

  /**
   * @returns Number of attachment rows (agents + skills) of the main repo.
   */
  async function rowCount(repo = repoId): Promise<number> {
    const a = await pg.handle.db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.repoId, repo));
    const s = await pg.handle.db.select().from(t.skillContextDocs).where(eq(t.skillContextDocs.repoId, repo));
    return a.length + s.length;
  }

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
    app = await makeApp();
    cloneDir = await mkdtemp(join(tmpdir(), 'devdigest-ctx-'));
    await put(A, '# A\nalpha rules');
    await put(B, '# B\nbeta rules');
    await put(C, '# C\ncharlie rules');
    await put('node_modules/docs/x.md', '# x');
    await put('.github/docs/y.md', '# y');
    await put('src/z.md', '# z');
    await put(BIG, Buffer.alloc(1024 * 1024 + 10, 'a'));
    await put(BIN, Buffer.from([0xff, 0xfe, 0xfd, 0x80]));
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'ctx', fullName: 'acme/ctx', clonePath: cloneDir })
      .returning();
    repoId = repo!.id;
    const [seeded] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    seedRepoId = seeded!.id;
  });
  afterAll(async () => {
    await pg?.stop();
    if (cloneDir) await rm(cloneDir, { recursive: true, force: true });
  });

  it('lists context documents by path with type, status, folders and used_by_agents', async () => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ContextDocumentList;
    expect(body.state).toBe('ok');
    expect(body.folders).toEqual(['specs', 'docs', 'insights']);
    expect(body.documents.map((x) => x.path)).toEqual([C, A, BIG, BIN, B]);
    const by = Object.fromEntries(body.documents.map((x) => [x.path, x]));
    expect(by[C]).toMatchObject({ type: 'specs', status: 'ok', used_by_agents: 0 });
    expect(by[A]).toMatchObject({ type: 'docs', status: 'ok' });
    expect(by[A]!.tokens).toBeGreaterThan(0);
    expect(by[B]).toMatchObject({ type: 'docs', status: 'ok' });
    expect(by[BIG]).toMatchObject({ status: 'too_large', tokens: null });
    expect(by[BIN]).toMatchObject({ status: 'unreadable', tokens: null });
    expect(body.truncated).toBe(false);
    expect(body.total_tokens).toBe(by[A]!.tokens! + by[B]!.tokens! + by[C]!.tokens!);
  });

  it('reports no_clone for a repo without a clone', async () => {
    const body = await list(seedRepoId);
    expect(body).toMatchObject({ state: 'no_clone', documents: [], truncated: false, total_tokens: 0 });
  });

  it('answers 404 for another workspace, unknown agent and unknown skill', async () => {
    const [ws2] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [repo2] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws2!.id, owner: 'x', name: 'y', fullName: 'x/y', clonePath: cloneDir })
      .returning();
    const [agent2] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: ws2!.id, name: 'foreign', provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    const [skill2] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: ws2!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    const mine = await newAgent('mine');
    const mineSkill = await newSkill('mine');
    const unknown = '00000000-0000-4000-8000-000000000000';

    const list404 = await app.inject({ method: 'GET', url: `/repos/${repo2!.id}/context` });
    expect(list404.statusCode).toBe(404);
    expect(list404.json().error.code).toBe('not_found');
    const doc404 = await app.inject({ method: 'GET', url: `/repos/${repo2!.id}/context/document?path=${A}` });
    expect(doc404.statusCode).toBe(404);
    expect((await getContextOf('agents', agent2!.id)).statusCode).toBe(404);
    expect((await getContextOf('agents', mine.id, repo2!.id)).statusCode).toBe(404);
    expect((await putContext('agents', mine.id, [], repo2!.id)).statusCode).toBe(404);
    expect((await getContextOf('skills', skill2!.id)).statusCode).toBe(404);
    expect((await getContextOf('skills', mineSkill.id, repo2!.id)).statusCode).toBe(404);
    expect((await getContextOf('agents', unknown)).statusCode).toBe(404);
    expect((await getContextOf('skills', unknown)).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/repos/${unknown}/context` })).statusCode).toBe(404);
  });

  it('serves the text of an ok document and 404s everything else without text', async () => {
    const ok = await app.inject({ method: 'GET', url: `/repos/${repoId}/context/document?path=${A}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ path: A, type: 'docs', text: '# A\nalpha rules' });

    for (const path of [BIG, BIN, 'docs/../src/z.md', '../secret.md', 'docs/missing.md', 'src/z.md']) {
      const res = await app.inject({
        method: 'GET',
        url: `/repos/${repoId}/context/document?path=${encodeURIComponent(path)}`,
      });
      expect(res.statusCode, path).toBe(404);
      expect(res.body).not.toContain('alpha');
      expect(res.json().error.code).toBe('not_found');
    }
  });

  it('keeps attach order, appends new paths and replaces the list on the second PUT', async () => {
    const agent = await newAgent('order');
    const first = await putContext('agents', agent.id, [B, A]);
    expect(first.statusCode).toBe(200);
    expect((first.json() as AgentContext).attached.map((x) => x.path)).toEqual([B, A]);

    const appended = await putContext('agents', agent.id, [B, A, C]);
    expect((appended.json() as AgentContext).attached.map((x) => x.path)).toEqual([B, A, C]);

    const second = await putContext('agents', agent.id, [C]);
    expect((second.json() as AgentContext).attached.map((x) => x.path)).toEqual([C]);
    const read = (await getContextOf('agents', agent.id)).json() as AgentContext;
    expect(read.attached.map((x) => x.path)).toEqual([C]);
    expect(read.attached[0]).toMatchObject({ status: 'ok', type: 'specs' });
    expect(read.total_tokens).toBe(read.attached[0]!.tokens);
  });

  it('SPEC-03 AC-20 AC-21 serializes the grouped outline in the PUT and GET bodies of agents and skills', async () => {
    const O1 = 'docs/outline-1.md';
    const O2 = 'docs/outline-2.md';
    const O3 = 'Specs/outline-3.md';
    for (const p of [O1, O2, O3]) await put(p, '# ' + p);
    const agent = await newAgent('outline');
    const put1 = (await putContext('agents', agent.id, [O2, O1, O3])).json() as AgentContext;
    const read = (await getContextOf('agents', agent.id)).json() as AgentContext;
    for (const body of [put1, read]) {
      expect(body.outline.map((g) => [g.type, g.heading, g.paths])).toEqual([
        ['specs', 'Project specifications', [O3]],
        ['docs', 'Project docs', [O2, O1]],
      ]);
      expect(body.outline.reduce((s, g) => s + g.tokens, 0)).toBe(body.total_tokens);
    }
    const skill = await newSkill('outline');
    const sPut = (await putContext('skills', skill.id, [O1])).json() as SkillContext;
    const sRead = (await getContextOf('skills', skill.id)).json() as SkillContext;
    for (const body of [sPut, sRead]) {
      expect(body.outline).toEqual([{ type: 'docs', heading: 'Project docs', tokens: body.total_tokens, paths: [O1] }]);
    }
    const empty = (await putContext('skills', skill.id, [])).json() as SkillContext;
    expect(empty.outline).toEqual([]);
    await putContext('agents', agent.id, []);
    for (const p of [O1, O2, O3]) await rm(join(cloneDir, ...p.split('/')));
  });

  it('rejects a new bad path with 422 and leaves the list unchanged', async () => {
    const agent = await newAgent('bad');
    await putContext('agents', agent.id, [A]);
    for (const bad of [BIG, BIN, 'docs/missing.md', 'src/z.md', 'docs/../src/z.md']) {
      const res = await putContext('agents', agent.id, [A, bad]);
      expect(res.statusCode, bad).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
    const read = (await getContextOf('agents', agent.id)).json() as AgentContext;
    expect(read.attached.map((x) => x.path)).toEqual([A]);

    const skill = await newSkill('bad');
    expect((await putContext('skills', skill.id, [BIN])).statusCode).toBe(422);
    expect(((await getContextOf('skills', skill.id)).json() as SkillContext).attached).toEqual([]);
  });

  it('keeps a path that went missing after attaching and marks it missing', async () => {
    const agent = await newAgent('gone');
    await put('docs/temp.md', '# temp');
    await putContext('agents', agent.id, ['docs/temp.md', A]);
    await rm(join(cloneDir, 'docs', 'temp.md'));
    const read = (await getContextOf('agents', agent.id)).json() as AgentContext;
    expect(read.attached.map((x) => [x.path, x.status])).toEqual([
      ['docs/temp.md', 'missing'],
      [A, 'ok'],
    ]);
    const kept = await putContext('agents', agent.id, ['docs/temp.md', A]);
    expect(kept.statusCode).toBe(200);
  });

  it('does not change the agent or skill version when attachments change', async () => {
    const agent = await newAgent('ver');
    const skill = await newSkill('ver');
    await putContext('agents', agent.id, [A]);
    await putContext('skills', skill.id, [B]);
    await putContext('agents', agent.id, [A, C]);
    const agentAfter = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json() as { version: number };
    const skillAfter = (await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).json() as { version: number };
    expect(agentAfter.version).toBe(agent.version);
    expect(skillAfter.version).toBe(skill.version);
  });

  it('counts direct attachments and enabled linked skills in used_by_agents, not disabled skills', async () => {
    const direct = await newAgent('direct');
    await putContext('agents', direct.id, [A]);

    const enabledSkill = await newSkill('on');
    await putContext('skills', enabledSkill.id, [B]);
    const viaSkill = await newAgent('via');
    await app.inject({ method: 'POST', url: `/agents/${viaSkill.id}/skills`, payload: { skill_id: enabledSkill.id } });

    await put('docs/off.md', '# off');
    const disabledSkill = await newSkill('off');
    await putContext('skills', disabledSkill.id, ['docs/off.md']);
    const viaDisabled = await newAgent('viaoff');
    await app.inject({ method: 'POST', url: `/agents/${viaDisabled.id}/skills`, payload: { skill_id: disabledSkill.id } });
    const off = await app.inject({ method: 'PUT', url: `/skills/${disabledSkill.id}`, payload: { enabled: false } });
    expect(off.statusCode).toBe(200);

    const inherited = (await getContextOf('agents', viaSkill.id)).json() as AgentContext;
    expect(inherited.inherited.map((x) => [x.path, x.skill_id])).toEqual([[B, enabledSkill.id]]);

    const by = Object.fromEntries((await list()).documents.map((x) => [x.path, x.used_by_agents]));
    expect(by[B]).toBe(1);
    expect(by['docs/off.md']).toBe(0);
    expect(by[A]).toBeGreaterThanOrEqual(1);
  });

  it('removes attachment rows when the repo, the agent or the skill is deleted', async () => {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'ctx-del', fullName: 'acme/ctx-del', clonePath: cloneDir })
      .returning();
    const agent = await newAgent('del');
    const skill = await newSkill('del');
    await putContext('agents', agent.id, [A], repo!.id);
    await putContext('skills', skill.id, [B], repo!.id);
    expect(await rowCount(repo!.id)).toBe(2);

    expect((await app.inject({ method: 'DELETE', url: `/repos/${repo!.id}` })).statusCode).toBe(200);
    expect(await rowCount(repo!.id)).toBe(0);

    await putContext('agents', agent.id, [A]);
    await putContext('skills', skill.id, [B]);
    const before = await rowCount();
    expect((await app.inject({ method: 'DELETE', url: `/agents/${agent.id}` })).statusCode).toBe(200);
    expect(await rowCount()).toBe(before - 1);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(200);
    expect(await rowCount()).toBe(before - 2);
  });

  describe('SPEC-04 rescan route', () => {
    /**
     * @param repo Repo id or any path segment.
     * @returns The POST rescan response.
     */
    function rescan(repo = repoId) {
      return app.inject({ method: 'POST', url: `/repos/${repo}/context/reindex` });
    }

    /**
     * @param body A document list.
     * @returns The list without its `generated_at` timestamp.
     */
    function withoutTime(body: ContextDocumentList): Omit<ContextDocumentList, 'generated_at'> {
      const { generated_at: _ignored, ...rest } = body;
      return rest;
    }

    it('SPEC-04 AC-1, AC-21: a file added to the clone shows up in the 200 response with tokens', async () => {
      const rel = 'docs/rescan-new.md';
      try {
        await put(rel, '# New\nfresh rescan text');
        const res = await rescan();
        expect(res.statusCode).toBe(200);
        const doc = (res.json() as ContextDocumentList).documents.find((x) => x.path === rel);
        expect(doc).toMatchObject({ path: rel, type: 'docs', status: 'ok' });
        expect(doc!.tokens).toBeGreaterThan(0);
      } finally {
        await rm(join(cloneDir, 'docs', 'rescan-new.md'), { force: true });
      }
    });

    it('SPEC-04 AC-3: the POST body equals the GET body except generated_at', async () => {
      const get = await list();
      const post = await rescan();
      expect(post.statusCode).toBe(200);
      expect(withoutTime(post.json() as ContextDocumentList)).toEqual(withoutTime(get));
    });

    it('SPEC-04 AC-5: a rescan leaves attachment rows, versions and the file on disk unchanged', async () => {
      const agent = await newAgent('rescan');
      const skill = await newSkill('rescan');
      expect((await putContext('agents', agent.id, [A])).statusCode).toBe(200);
      expect((await putContext('skills', skill.id, [A])).statusCode).toBe(200);
      const rowsBefore = await rowCount();
      const agentBefore = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json() as { version: number };
      const skillBefore = (await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).json() as { version: number };
      const diskBefore = await readFile(join(cloneDir, ...A.split('/')), 'utf8');

      expect((await rescan()).statusCode).toBe(200);

      expect(await rowCount()).toBe(rowsBefore);
      const agentAfter = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json() as { version: number };
      const skillAfter = (await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).json() as { version: number };
      expect(agentAfter.version).toBe(agentBefore.version);
      expect(skillAfter.version).toBe(skillBefore.version);
      expect(await readFile(join(cloneDir, ...A.split('/')), 'utf8')).toBe(diskBefore);
    });

    it('SPEC-04 AC-8: a repo without a clone answers no_clone with an empty list', async () => {
      const res = await rescan(seedRepoId);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ state: 'no_clone', documents: [], truncated: false, total_tokens: 0 });
    });

    it('SPEC-04 AC-9: a repo of another workspace and an unknown repo answer 404 not_found', async () => {
      const [ws2] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-rescan' }).returning();
      const [repo2] = await pg.handle.db
        .insert(t.repos)
        .values({ workspaceId: ws2!.id, owner: 'x', name: 'rescan', fullName: 'x/rescan', clonePath: cloneDir })
        .returning();
      for (const id of [repo2!.id, '00000000-0000-4000-8000-000000000000']) {
        const res = await rescan(id);
        expect(res.statusCode, id).toBe(404);
        const error = (res.json() as { error: { code: string; message: string } }).error;
        expect(error.code).toBe('not_found');
        expect(typeof error.message).toBe('string');
        expect(error.message.length).toBeGreaterThan(0);
      }
    });

    it('SPEC-04 AC-10: a malformed repo id answers 422 validation_error', async () => {
      const res = await rescan('not-a-uuid');
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    });
  });
});
