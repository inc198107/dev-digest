import { describe, it, expect, beforeEach } from 'vitest';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import type {
  ContextAttachmentsStore,
  ContextDirectory,
  ContextDocListing,
  ContextDocRead,
  ContextDocsReader,
} from '../src/modules/project-context/ports.js';

/**
 * `collectForRepo` against in-memory fakes of the module's own ports: no Postgres, no disk,
 * no Container, no vi.mock.
 */

const WS = 'ws-1';
const REPO = 'repo-1';
const ROOT = '/clones/repo-1';
const FOLDERS = ['specs', 'docs', 'insights'];

/** Fake clone: path → file kind or text. */
class FakeReader implements ContextDocsReader {
  exists = true;
  files = new Map<string, { text?: string; kind?: Exclude<ContextDocRead['kind'], 'ok'> }>();
  async cloneExists(): Promise<boolean> {
    return this.exists;
  }
  async listMarkdown(): Promise<ContextDocListing[]> {
    return [];
  }
  async read(_root: string, relPath: string): Promise<ContextDocRead> {
    const f = this.files.get(relPath);
    if (!f) return { kind: 'missing' };
    if (f.kind) return { kind: f.kind };
    return { kind: 'ok', text: f.text ?? '', bytes: f.text?.length ?? 0 };
  }
}

/** Fake store keyed by owner id (one repo). */
class FakeStore implements ContextAttachmentsStore {
  agent = new Map<string, string[]>();
  skill = new Map<string, string[]>();
  async listAgent(agentId: string): Promise<string[]> {
    return this.agent.get(agentId) ?? [];
  }
  async listSkill(skillId: string): Promise<string[]> {
    return this.skill.get(skillId) ?? [];
  }
  async listForSkills(skillIds: string[]): Promise<{ skillId: string; path: string }[]> {
    return skillIds.flatMap((skillId) => (this.skill.get(skillId) ?? []).map((path) => ({ skillId, path })));
  }
  async replaceAgent(): Promise<void> {}
  async replaceSkill(): Promise<void> {}
  async repoAttachments() {
    return { agentDocs: [], skillDocs: [] };
  }
}

/** Fake directory: agents a1, a2 enabled, a3 disabled; skills s1 (enabled for a1), s2 (disabled, never listed). */
class FakeDirectory implements ContextDirectory {
  clonePath: string | null = ROOT;
  links = new Map<string, string[]>();
  async findRepo(ws: string, id: string) {
    return ws === WS && id === REPO ? { id, clonePath: this.clonePath } : undefined;
  }
  async findAgent(_ws: string, id: string) {
    return { id };
  }
  async findSkill(_ws: string, id: string) {
    return { id };
  }
  async enabledSkillsOf(_ws: string, agentId: string) {
    return (this.links.get(agentId) ?? []).map((id) => ({ id, name: id }));
  }
  async agentIds() {
    return ['a1', 'a2', 'a3'];
  }
  async enabledAgentIds() {
    return ['a1', 'a2'];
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

describe('collectForRepo', () => {
  it('returns nothing for a repo outside the workspace', async () => {
    store.agent.set('a1', ['specs/a.md']);
    expect(await service.collectForRepo('other-ws', REPO)).toEqual({ documents: [], skipped: [] });
    expect(await service.collectForRepo(WS, 'nope')).toEqual({ documents: [], skipped: [] });
  });

  it('merges direct and skill attachments of enabled agents only, each path once, sorted (AC-36)', async () => {
    reader.files.set('specs/b.md', { text: 'b' });
    reader.files.set('docs/a.md', { text: 'aa' });
    reader.files.set('specs/c.md', { text: 'ccc' });
    reader.files.set('specs/off.md', { text: 'x' });
    reader.files.set('specs/skill-off.md', { text: 'y' });
    store.agent.set('a1', ['specs/b.md', 'docs/a.md']);
    store.agent.set('a2', ['specs/b.md']);
    store.agent.set('a3', ['specs/off.md']);
    directory.links.set('a2', ['s1']);
    store.skill.set('s1', ['specs/c.md', 'docs/a.md']);
    store.skill.set('s2', ['specs/skill-off.md']);

    const out = await service.collectForRepo(WS, REPO);
    expect(out.documents.map((d) => d.path)).toEqual(['docs/a.md', 'specs/b.md', 'specs/c.md']);
    expect(out.documents.map((d) => d.tokens)).toEqual([2, 1, 3]);
    expect(out.skipped).toEqual([]);
  });

  it('skips every path with no_clone when the repo has no clone (AC-39)', async () => {
    store.agent.set('a1', ['specs/b.md']);
    store.agent.set('a2', ['specs/a.md']);
    directory.clonePath = null;
    const out = await service.collectForRepo(WS, REPO);
    expect(out.documents).toEqual([]);
    expect(out.skipped.map((s) => s.path)).toEqual(['specs/a.md', 'specs/b.md']);
    expect(new Set(out.skipped.map((s) => s.reason)).size).toBe(1);
  });

  it('skips an unreadable file with its reason and keeps the rest (AC-39)', async () => {
    reader.files.set('specs/a.md', { text: 'a' });
    reader.files.set('specs/bad.md', { kind: 'unreadable' });
    reader.files.set('specs/big.md', { kind: 'too_large' });
    store.agent.set('a1', ['specs/a.md', 'specs/bad.md', 'specs/big.md', 'specs/gone.md']);
    const out = await service.collectForRepo(WS, REPO);
    expect(out.documents.map((d) => d.path)).toEqual(['specs/a.md']);
    expect(out.skipped.map((s) => s.path)).toEqual(['specs/bad.md', 'specs/big.md', 'specs/gone.md']);
    expect(new Set(out.skipped.map((s) => s.reason)).size).toBe(3);
  });
});
