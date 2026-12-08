import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextDocumentList } from '@devdigest/shared';
import projectContextRoutes from '../src/modules/project-context/routes.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { CachingTokenizer } from '../src/adapters/tokenizer/index.js';
import type {
  ContextAttachmentsStore,
  ContextDirectory,
  ContextDocListing,
  ContextDocRead,
  ContextDocsReader,
} from '../src/modules/project-context/ports.js';

/**
 * SPEC-04 rescan route over a bare Fastify app and the real ProjectContextService with in-memory
 * fakes of its own ports: no Postgres, no disk, no vi.mock. The git, GitHub, repo-intel, jobs and
 * LLM ports are forbidden Proxies that record every call.
 */

const WS = 'ws-1';
const REPO = '22222222-2222-4222-8222-222222222222';
const ROOT = '/clones/rescan';
const FOLDERS = ['specs', 'docs', 'insights'];
const REINDEX_URL = `/repos/${REPO}/context/reindex`;
const LIST_URL = `/repos/${REPO}/context`;

/** Fake clone: path → text. */
class FakeReader implements ContextDocsReader {
  exists = true;
  files = new Map<string, string>();
  async cloneExists(): Promise<boolean> {
    return this.exists;
  }
  async listMarkdown(): Promise<ContextDocListing[]> {
    return [...this.files.entries()].map(([path, text]) => ({ path, bytes: text.length }));
  }
  async read(_root: string, relPath: string): Promise<ContextDocRead> {
    const text = this.files.get(relPath);
    return text === undefined ? { kind: 'missing' } : { kind: 'ok', text, bytes: text.length };
  }
}

/** Fake store; `replaced` records every replace call. */
class FakeStore implements ContextAttachmentsStore {
  agent = new Map<string, string[]>();
  skill = new Map<string, string[]>();
  replaced: string[] = [];
  private key(owner: string, repo: string): string {
    return `${owner}|${repo}`;
  }
  async listAgent(agentId: string, repoId: string): Promise<string[]> {
    return this.agent.get(this.key(agentId, repoId)) ?? [];
  }
  async listSkill(skillId: string, repoId: string): Promise<string[]> {
    return this.skill.get(this.key(skillId, repoId)) ?? [];
  }
  async listForSkills(skillIds: string[], repoId: string): Promise<{ skillId: string; path: string }[]> {
    return skillIds.flatMap((skillId) => (this.skill.get(this.key(skillId, repoId)) ?? []).map((path) => ({ skillId, path })));
  }
  async replaceAgent(agentId: string, repoId: string, paths: string[]): Promise<void> {
    this.replaced.push(`agent:${agentId}`);
    this.agent.set(this.key(agentId, repoId), paths);
  }
  async replaceSkill(skillId: string, repoId: string, paths: string[]): Promise<void> {
    this.replaced.push(`skill:${skillId}`);
    this.skill.set(this.key(skillId, repoId), paths);
  }
  async repoAttachments(repoId: string): Promise<{
    agentDocs: { agentId: string; path: string }[];
    skillDocs: { skillId: string; path: string }[];
  }> {
    const agentDocs: { agentId: string; path: string }[] = [];
    const skillDocs: { skillId: string; path: string }[] = [];
    for (const [k, paths] of this.agent) {
      const [agentId, repo] = k.split('|');
      if (repo === repoId) paths.forEach((path) => agentDocs.push({ agentId: agentId as string, path }));
    }
    for (const [k, paths] of this.skill) {
      const [skillId, repo] = k.split('|');
      if (repo === repoId) paths.forEach((path) => skillDocs.push({ skillId: skillId as string, path }));
    }
    return { agentDocs, skillDocs };
  }
}

/** Fake directory: one workspace, one repo, two agents and two skills. */
class FakeDirectory implements ContextDirectory {
  clonePath: string | null = ROOT;
  agents = new Set(['a1', 'a2']);
  skills = new Map([
    ['s1', 'Style'],
    ['s2', 'Arch'],
  ]);
  links = new Map<string, string[]>();
  async findRepo(ws: string, id: string) {
    return ws === WS && id === REPO ? { id, clonePath: this.clonePath } : undefined;
  }
  async findAgent(ws: string, id: string) {
    return ws === WS && this.agents.has(id) ? { id } : undefined;
  }
  async findSkill(ws: string, id: string) {
    return ws === WS && this.skills.has(id) ? { id } : undefined;
  }
  async enabledSkillsOf(_ws: string, agentId: string) {
    return (this.links.get(agentId) ?? []).map((id) => ({ id, name: this.skills.get(id) as string }));
  }
  async agentIds() {
    return [...this.agents];
  }
  async enabledAgentIds() {
    return [...this.agents];
  }
}

let app: ReturnType<typeof Fastify> | undefined;
let reader: FakeReader;
let store: FakeStore;
let directory: FakeDirectory;
let forbidden: string[];
let uowRuns: number;
let counted: string[];
let clockMs: number;

/**
 * @param name Port name for the recorded call.
 * @returns A Proxy whose every method records its call into `forbidden` and throws.
 */
function forbiddenPort(name: string): object {
  return new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'then' || typeof prop === 'symbol') return undefined;
        return () => {
          forbidden.push(`${name}.${prop}`);
          throw new Error(`forbidden call ${name}.${prop}`);
        };
      },
    },
  );
}

/**
 * @returns The service wired to the fakes and a caching tokenizer over a counting inner one.
 */
function makeService(): ProjectContextService {
  const inner = {
    count: (text: string): number => {
      counted.push(text);
      return text.length;
    },
  };
  return new ProjectContextService({
    reader,
    tokens: new CachingTokenizer(inner),
    store,
    uow: {
      run: (work) => {
        uowRuns += 1;
        return work(store);
      },
    },
    directory,
    folders: FOLDERS,
    now: () => new Date(clockMs),
  });
}

beforeEach(async () => {
  reader = new FakeReader();
  store = new FakeStore();
  directory = new FakeDirectory();
  forbidden = [];
  uowRuns = 0;
  counted = [];
  clockMs = Date.parse('2026-01-02T03:04:05.000Z');
  reader.files.set('docs/a.md', 'alpha');
  reader.files.set('specs/b.md', 'bravo!');

  const llm = (): never => {
    forbidden.push('llm');
    throw new Error('forbidden call llm');
  };
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('container', {
    auth: { currentUser: async () => ({ id: 'u1' }), currentWorkspace: async () => ({ id: WS }) },
    projectContextService: makeService(),
    git: forbiddenPort('git'),
    github: forbiddenPort('github'),
    repoIntel: forbiddenPort('repoIntel'),
    jobs: forbiddenPort('jobs'),
    llm,
  } as never);
  await app.register(projectContextRoutes);
  await app.ready();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * @param method HTTP method.
 * @param url Request REINDEX_URL.
 * @returns The status code and parsed body.
 */
async function call(method: 'GET' | 'POST', url: string): Promise<{ status: number; body: ContextDocumentList }> {
  const res = await app!.inject({ method, url });
  return { status: res.statusCode, body: res.json() as ContextDocumentList };
}

describe('SPEC-04 rescan route (hermetic)', () => {
  it('SPEC-04 AC-2, AC-3: POST returns the GET body except generated_at, and the contract parses it', async () => {
    const get = await call('GET', LIST_URL);
    clockMs += 60_000;
    const post = await call('POST', REINDEX_URL);
    expect(post.status).toBe(200);
    expect(ContextDocumentList.safeParse(post.body).success).toBe(true);
    const { generated_at: postAt, ...postRest } = post.body;
    const { generated_at: getAt, ...getRest } = get.body;
    expect(postRest).toEqual(getRest);
    expect(postAt).toBe(new Date(clockMs).toISOString());
    expect(postAt).not.toBe(getAt);
  });

  it('SPEC-04 AC-4, AC-6: a rescan calls no git, GitHub, repo-intel, job or LLM port', async () => {
    const post = await call('POST', REINDEX_URL);
    expect(post.status).toBe(200);
    expect(forbidden).toEqual([]);
  });

  it('SPEC-04 AC-5: a rescan writes nothing: no unit of work, no replace, clone and attachments unchanged', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md']);
    const filesBefore = [...reader.files.entries()];
    const agentBefore = [...store.agent.entries()];
    const skillBefore = [...store.skill.entries()];
    const post = await call('POST', REINDEX_URL);
    expect(post.status).toBe(200);
    expect(uowRuns).toBe(0);
    expect(store.replaced).toEqual([]);
    expect([...reader.files.entries()]).toEqual(filesBefore);
    expect([...store.agent.entries()]).toEqual(agentBefore);
    expect([...store.skill.entries()]).toEqual(skillBefore);
    expect(post.body.documents.find((d) => d.path === 'docs/a.md')?.used_by_agents).toBe(1);
  });

  it('SPEC-04 AC-7: a changed file is recounted: tokens follow the new text, not the cache', async () => {
    await call('GET', LIST_URL);
    reader.files.set('docs/a.md', 'a much longer replacement text');
    const post = await call('POST', REINDEX_URL);
    const doc = post.body.documents.find((d) => d.path === 'docs/a.md');
    expect(doc?.tokens).toBe('a much longer replacement text'.length);
    expect(counted).toContain('a much longer replacement text');
  });

  it('SPEC-04 AC-8: a repo without a clone path answers no_clone with an empty list', async () => {
    directory.clonePath = null;
    const post = await call('POST', REINDEX_URL);
    expect(post.status).toBe(200);
    expect(post.body).toMatchObject({ state: 'no_clone', documents: [], truncated: false, total_tokens: 0 });
  });

  it('SPEC-04 AC-8: a clone directory that no longer exists answers no_clone with an empty list', async () => {
    reader.exists = false;
    const post = await call('POST', REINDEX_URL);
    expect(post.status).toBe(200);
    expect(post.body).toMatchObject({ state: 'no_clone', documents: [], truncated: false, total_tokens: 0 });
  });
});
