import { describe, it, expect, beforeEach } from 'vitest';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import type {
  ContextAttachmentsStore,
  ContextDirectory,
  ContextDocListing,
  ContextDocRead,
  ContextDocsReader,
} from '../src/modules/project-context/ports.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';

/**
 * Project context use cases against in-memory fakes of their own ports: no Postgres, no disk,
 * no Container, no vi.mock.
 */

const WS = 'ws-1';
const REPO = 'repo-1';
const ROOT = '/clones/repo-1';
const FOLDERS = ['specs', 'docs', 'insights'];
const MIB = 1024 * 1024;

/** Fake clone: path → file; `reads` records every read call. */
class FakeReader implements ContextDocsReader {
  exists = true;
  files = new Map<string, { text?: string; bytes?: number; kind?: Exclude<ContextDocRead['kind'], 'ok'> }>();
  reads: string[] = [];

  addText(path: string, text: string): void {
    this.files.set(path, { text });
  }
  async cloneExists(): Promise<boolean> {
    return this.exists;
  }
  async listMarkdown(): Promise<ContextDocListing[]> {
    return [...this.files.entries()].map(([path, f]) => ({ path, bytes: f.bytes ?? f.text?.length ?? 0 }));
  }
  async read(_root: string, relPath: string): Promise<ContextDocRead> {
    this.reads.push(relPath);
    const f = this.files.get(relPath);
    if (!f) return { kind: 'missing' };
    if (f.kind) return { kind: f.kind };
    return { kind: 'ok', text: f.text ?? '', bytes: f.text?.length ?? 0 };
  }
}

/** Fake store; `replaced` records replace calls. */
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

/** Fake directory: one workspace, one repo, agents and skills by id. */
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

let reader: FakeReader;
let store: FakeStore;
let directory: FakeDirectory;
let service: ProjectContextService;

beforeEach(() => {
  reader = new FakeReader();
  store = new FakeStore();
  directory = new FakeDirectory();
  service = new ProjectContextService({
    reader,
    tokens: { count: (text) => text.length },
    store,
    uow: { run: (work) => work(store) },
    directory,
    folders: FOLDERS,
    now: () => new Date('2026-01-02T03:04:05.000Z'),
  });
});

describe('listDocuments', () => {
  it('answers 404 for an unknown repo (AC-12)', async () => {
    await expect(service.listDocuments(WS, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers no_clone with the folders for a missing or absent clone (AC-11)', async () => {
    directory.clonePath = null;
    const none = await service.listDocuments(WS, REPO);
    expect(none).toMatchObject({ state: 'no_clone', documents: [], folders: FOLDERS, truncated: false });
    directory.clonePath = ROOT;
    reader.exists = false;
    expect((await service.listDocuments(WS, REPO)).state).toBe('no_clone');
  });

  it('filters by folder, sorts by code units, types and counts tokens once per file (AC-5, AC-8, AC-6)', async () => {
    reader.addText('docs/b.md', 'bbbb');
    reader.addText('docs/B.md', 'BB');
    reader.addText('specs/a.md', 'aaa');
    reader.addText('src/readme.md', 'ignored');
    reader.addText('docs/.hidden/x.md', 'ignored');
    const list = await service.listDocuments(WS, REPO);
    expect(list.state).toBe('ok');
    expect(list.generated_at).toBe('2026-01-02T03:04:05.000Z');
    expect(list.documents.map((d) => [d.path, d.type, d.tokens])).toEqual([
      ['docs/B.md', 'docs', 2],
      ['docs/b.md', 'docs', 4],
      ['specs/a.md', 'specs', 3],
    ]);
    expect(list.total_tokens).toBe(9);
    expect(reader.reads.sort()).toEqual(['docs/B.md', 'docs/b.md', 'specs/a.md']);
  });

  it('marks a file over 1 MiB too_large without reading it, and a non-UTF-8 file unreadable (AC-7, AC-85)', async () => {
    reader.files.set('docs/big.md', { bytes: MIB + 1 });
    reader.files.set('docs/bin.md', { kind: 'unreadable', bytes: 10 });
    reader.addText('docs/ok.md', 'x');
    const list = await service.listDocuments(WS, REPO);
    const byPath = Object.fromEntries(list.documents.map((d) => [d.path, d]));
    expect(byPath['docs/big.md']).toMatchObject({ status: 'too_large', tokens: null });
    expect(byPath['docs/bin.md']).toMatchObject({ status: 'unreadable', tokens: null });
    expect(byPath['docs/ok.md']).toMatchObject({ status: 'ok', tokens: 1 });
    expect(reader.reads).not.toContain('docs/big.md');
    expect(list.total_tokens).toBe(1);
  });

  it('skips a file that vanished while it was read', async () => {
    reader.files.set('docs/gone.md', { kind: 'missing', bytes: 3 });
    reader.addText('docs/here.md', 'x');
    const list = await service.listDocuments(WS, REPO);
    expect(list.documents.map((d) => d.path)).toEqual(['docs/here.md']);
  });

  it('returns the first 500 and marks the list truncated (AC-8, AC-9)', async () => {
    for (let i = 0; i < 501; i++) reader.addText(`docs/${String(i).padStart(4, '0')}.md`, 'x');
    const list = await service.listDocuments(WS, REPO);
    expect(list.documents).toHaveLength(500);
    expect(list.truncated).toBe(true);
    expect(list.documents[0]?.path).toBe('docs/0000.md');
    expect(list.documents[499]?.path).toBe('docs/0499.md');
  });

  it('is not truncated at exactly 500 and reports empty state with folders (AC-53)', async () => {
    const empty = await service.listDocuments(WS, REPO);
    expect(empty).toMatchObject({ state: 'ok', documents: [], folders: FOLDERS, truncated: false });
    for (let i = 0; i < 500; i++) reader.addText(`docs/${i}.md`, 'x');
    expect((await service.listDocuments(WS, REPO)).truncated).toBe(false);
  });

  it('counts used_by_agents for every status through direct attachments and linked skills (AC-46, AC-87)', async () => {
    reader.addText('docs/a.md', 'x');
    reader.files.set('docs/big.md', { bytes: MIB + 1 });
    store.agent.set(`a1|${REPO}`, ['docs/a.md', 'docs/big.md']);
    store.skill.set(`s1|${REPO}`, ['docs/a.md']);
    directory.links.set('a1', ['s1']);
    directory.links.set('a2', ['s1']);
    const list = await service.listDocuments(WS, REPO);
    const byPath = Object.fromEntries(list.documents.map((d) => [d.path, d.used_by_agents]));
    expect(byPath).toEqual({ 'docs/a.md': 2, 'docs/big.md': 1 });
  });
});

describe('getDocument', () => {
  it('returns the text of an ok document (AC-13)', async () => {
    reader.addText('docs/a.md', 'hello');
    expect(await service.getDocument(WS, REPO, 'docs/a.md')).toEqual({
      path: 'docs/a.md',
      type: 'docs',
      tokens: 5,
      text: 'hello',
    });
  });

  it('answers 404 for unknown repo, no clone, not-a-context path and non-ok reads (AC-12, AC-14)', async () => {
    reader.files.set('docs/big.md', { kind: 'too_large' });
    reader.files.set('docs/bin.md', { kind: 'unreadable' });
    reader.files.set('docs/link.md', { kind: 'not_allowed' });
    reader.addText('src/a.md', 'x');
    for (const path of ['docs/big.md', 'docs/bin.md', 'docs/link.md', 'docs/none.md', 'src/a.md', '../x.md']) {
      await expect(service.getDocument(WS, REPO, path)).rejects.toBeInstanceOf(NotFoundError);
    }
    await expect(service.getDocument(WS, 'nope', 'docs/a.md')).rejects.toBeInstanceOf(NotFoundError);
    directory.clonePath = null;
    await expect(service.getDocument(WS, REPO, 'docs/a.md')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('agent context', () => {
  beforeEach(() => {
    reader.addText('docs/a.md', 'aaaa');
    reader.addText('docs/b.md', 'bb');
    reader.addText('specs/c.md', 'c');
  });

  it('answers 404 for an unknown agent or repo (AC-12)', async () => {
    await expect(service.getAgentContext(WS, 'zz', REPO)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getAgentContext(WS, 'a1', 'zz')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lists own and inherited attachments with statuses and a total that counts each path once (AC-24, AC-25, AC-31)', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md', 'docs/gone.md']);
    store.skill.set(`s1|${REPO}`, ['docs/a.md', 'docs/b.md']);
    store.skill.set(`s2|${REPO}`, ['specs/c.md', 'docs/b.md']);
    directory.links.set('a1', ['s1', 's2']);
    const ctx = await service.getAgentContext(WS, 'a1', REPO);
    expect(ctx.attached).toEqual([
      { path: 'docs/a.md', type: 'docs', tokens: 4, status: 'ok' },
      { path: 'docs/gone.md', type: 'docs', tokens: null, status: 'missing' },
    ]);
    expect(ctx.inherited.map((i) => [i.path, i.skill_id, i.skill_name])).toEqual([
      ['docs/b.md', 's1', 'Style'],
      ['specs/c.md', 's2', 'Arch'],
    ]);
    expect(ctx.total_tokens).toBe(4 + 2 + 1);
  });

  it('marks everything missing, type kept, when the repo has no clone (AC-31)', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md', 'notes/zzz.md']);
    directory.clonePath = null;
    const ctx = await service.getAgentContext(WS, 'a1', REPO);
    expect(ctx.attached).toEqual([
      { path: 'docs/a.md', type: 'docs', tokens: null, status: 'missing' },
      { path: 'notes/zzz.md', type: null, tokens: null, status: 'missing' },
    ]);
    expect(ctx.total_tokens).toBe(0);
    expect(ctx.outline).toEqual([]);
  });

  it('SPEC-03 AC-21 AC-1 AC-4 AC-5 AC-24 AC-23 outlines own and inherited ok documents in run order, path once, no missing, with no extra reads', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md', 'docs/gone.md']);
    store.skill.set(`s1|${REPO}`, ['docs/a.md', 'docs/b.md']);
    store.skill.set(`s2|${REPO}`, ['specs/c.md', 'docs/b.md', 'docs/gone2.md']);
    directory.links.set('a1', ['s1', 's2']);
    const ctx = await service.getAgentContext(WS, 'a1', REPO);
    expect(ctx.outline).toEqual([
      { type: 'specs', heading: 'Project specifications', tokens: 1, paths: ['specs/c.md'] },
      { type: 'docs', heading: 'Project docs', tokens: 4 + 2, paths: ['docs/a.md', 'docs/b.md'] },
    ]);
    expect(ctx.outline.reduce((s, g) => s + g.tokens, 0)).toBe(ctx.total_tokens);
    expect([...reader.reads].sort()).toEqual(['docs/a.md', 'docs/b.md', 'docs/gone.md', 'docs/gone2.md', 'specs/c.md']);
  });

  it('SPEC-03 AC-26 outline headings and path order equal the documents a run collects', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md']);
    store.skill.set(`s1|${REPO}`, ['docs/b.md']);
    store.skill.set(`s2|${REPO}`, ['specs/c.md']);
    directory.links.set('a1', ['s1', 's2']);
    const ctx = await service.getAgentContext(WS, 'a1', REPO);
    const run = await service.collectForRun(WS, 'a1', REPO);
    expect(ctx.outline.flatMap((g) => g.paths)).toEqual(run.documents.map((d) => d.path));
  });

  it('SPEC-03 AC-21 returns the outline from a save', async () => {
    const saved = await service.saveAgentContext(WS, 'a1', { repo_id: REPO, paths: ['docs/b.md', 'specs/c.md'] });
    expect(saved.outline.map((g) => [g.heading, g.paths])).toEqual([
      ['Project specifications', ['specs/c.md']],
      ['Project docs', ['docs/b.md']],
    ]);
  });

  it('saves a list in the given order, returns the new context and keeps later saves (AC-32, AC-33, AC-38)', async () => {
    const first = await service.saveAgentContext(WS, 'a1', { repo_id: REPO, paths: ['docs/b.md', 'docs/a.md'] });
    expect(first.attached.map((a) => a.path)).toEqual(['docs/b.md', 'docs/a.md']);
    const second = await service.saveAgentContext(WS, 'a1', { repo_id: REPO, paths: ['specs/c.md'] });
    expect(second.attached.map((a) => a.path)).toEqual(['specs/c.md']);
    expect(store.agent.get(`a1|${REPO}`)).toEqual(['specs/c.md']);
    const cleared = await service.saveAgentContext(WS, 'a1', { repo_id: REPO, paths: [] });
    expect(cleared.attached).toEqual([]);
  });

  it('rejects the whole save with a 422 naming the path and stores nothing (AC-36)', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md']);
    reader.files.set('docs/big.md', { kind: 'too_large' });
    reader.files.set('docs/bin.md', { kind: 'unreadable' });
    for (const bad of ['docs/big.md', 'docs/bin.md', 'docs/none.md', 'src/x.md', '../../etc/passwd.md']) {
      const err = await service
        .saveAgentContext(WS, 'a1', { repo_id: REPO, paths: ['docs/b.md', bad] })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as Error).message).toContain(bad);
    }
    expect(store.replaced).toEqual([]);
    expect(store.agent.get(`a1|${REPO}`)).toEqual(['docs/a.md']);
  });

  it('keeps an already attached path that went missing when saving (AC-36 only checks added paths)', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/gone.md']);
    const ctx = await service.saveAgentContext(WS, 'a1', { repo_id: REPO, paths: ['docs/gone.md', 'docs/a.md'] });
    expect(ctx.attached.map((a) => [a.path, a.status])).toEqual([
      ['docs/gone.md', 'missing'],
      ['docs/a.md', 'ok'],
    ]);
  });

  it('answers 404 on save for an unknown agent or repo (AC-12)', async () => {
    await expect(service.saveAgentContext(WS, 'zz', { repo_id: REPO, paths: [] })).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.saveAgentContext(WS, 'a1', { repo_id: 'zz', paths: [] })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('skill context', () => {
  beforeEach(() => {
    reader.addText('docs/a.md', 'aaaa');
  });

  it('lists attachments with statuses and a total without missing ones (AC-26, AC-31)', async () => {
    store.skill.set(`s1|${REPO}`, ['docs/a.md', 'docs/gone.md']);
    const ctx = await service.getSkillContext(WS, 's1', REPO);
    expect(ctx).toEqual({
      repo_id: REPO,
      attached: [
        { path: 'docs/a.md', type: 'docs', tokens: 4, status: 'ok' },
        { path: 'docs/gone.md', type: 'docs', tokens: null, status: 'missing' },
      ],
      total_tokens: 4,
      outline: [{ type: 'docs', heading: 'Project docs', tokens: 4, paths: ['docs/a.md'] }],
    });
  });

  it('SPEC-03 AC-20 AC-25 returns the outline from a save and an empty one without a clone', async () => {
    const saved = await service.saveSkillContext(WS, 's1', { repo_id: REPO, paths: ['docs/a.md'] });
    expect(saved.outline).toEqual([{ type: 'docs', heading: 'Project docs', tokens: 4, paths: ['docs/a.md'] }]);
    directory.clonePath = null;
    expect((await service.getSkillContext(WS, 's1', REPO)).outline).toEqual([]);
  });

  it('saves, 422s for a bad new path and 404s for unknown ids (AC-12, AC-36)', async () => {
    const saved = await service.saveSkillContext(WS, 's1', { repo_id: REPO, paths: ['docs/a.md'] });
    expect(saved.attached).toHaveLength(1);
    await expect(
      service.saveSkillContext(WS, 's1', { repo_id: REPO, paths: ['docs/a.md', 'docs/none.md'] }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(store.skill.get(`s1|${REPO}`)).toEqual(['docs/a.md']);
    await expect(service.getSkillContext(WS, 'zz', REPO)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.saveSkillContext(WS, 's1', { repo_id: 'zz', paths: [] })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('collectForRun', () => {
  it('SPEC-03 AC-4 AC-5 AC-1 groups by configured folder, keeps collection order inside a group and first occurrence, with no size cap', async () => {
    reader.addText('docs/a.md', 'a');
    reader.addText('docs/b.md', 'b'.repeat(50_000));
    reader.addText('specs/c.md', 'c');
    store.agent.set(`a1|${REPO}`, ['docs/b.md']);
    store.skill.set(`s1|${REPO}`, ['docs/a.md', 'docs/b.md']);
    store.skill.set(`s2|${REPO}`, ['specs/c.md']);
    directory.links.set('a1', ['s1', 's2']);
    const out = await service.collectForRun(WS, 'a1', REPO);
    expect(out.documents.map((d) => [d.path, d.tokens])).toEqual([
      ['specs/c.md', 1],
      ['docs/b.md', 50_000],
      ['docs/a.md', 1],
    ]);
    expect(out.documents.map((d) => [d.type, d.heading])).toEqual([
      ['specs', 'Project specifications'],
      ['docs', 'Project docs'],
      ['docs', 'Project docs'],
    ]);
    expect(out.skipped).toEqual([]);
  });

  it('SPEC-03 AC-4 keeps skipped paths in collection order', async () => {
    reader.addText('specs/c.md', 'c');
    store.agent.set(`a1|${REPO}`, ['docs/none.md', 'src/out.md']);
    store.skill.set(`s1|${REPO}`, ['specs/c.md', 'docs/none2.md']);
    directory.links.set('a1', ['s1']);
    const out = await service.collectForRun(WS, 'a1', REPO);
    expect(out.skipped.map((s) => s.path)).toEqual(['docs/none.md', 'src/out.md', 'docs/none2.md']);
  });

  it('skips unreadable documents with a reason and keeps the rest (AC-59)', async () => {
    reader.addText('docs/ok.md', 'x');
    reader.files.set('docs/big.md', { kind: 'too_large' });
    reader.files.set('docs/bin.md', { kind: 'unreadable' });
    reader.files.set('docs/link.md', { kind: 'not_allowed' });
    store.agent.set(`a1|${REPO}`, ['docs/big.md', 'docs/bin.md', 'docs/link.md', 'docs/none.md', 'src/out.md', 'docs/ok.md']);
    const out = await service.collectForRun(WS, 'a1', REPO);
    expect(out.documents.map((d) => d.path)).toEqual(['docs/ok.md']);
    expect(out.skipped).toEqual([
      { path: 'docs/big.md', reason: 'too_large' },
      { path: 'docs/bin.md', reason: 'unreadable' },
      { path: 'docs/link.md', reason: 'not_allowed' },
      { path: 'docs/none.md', reason: 'missing' },
      { path: 'src/out.md', reason: 'not_allowed' },
    ]);
  });

  it('skips everything with no_clone when the repo has no clone (AC-59)', async () => {
    store.agent.set(`a1|${REPO}`, ['docs/a.md', 'docs/b.md']);
    directory.clonePath = null;
    const out = await service.collectForRun(WS, 'a1', REPO);
    expect(out.documents).toEqual([]);
    expect(out.skipped).toEqual([
      { path: 'docs/a.md', reason: 'no_clone' },
      { path: 'docs/b.md', reason: 'no_clone' },
    ]);
    expect(reader.reads).toEqual([]);
  });

  it('returns nothing for an unknown repo and for an agent with no attachments', async () => {
    expect(await service.collectForRun(WS, 'a1', 'zz')).toEqual({ documents: [], skipped: [] });
    expect(await service.collectForRun(WS, 'a1', REPO)).toEqual({ documents: [], skipped: [] });
  });
});
