import { describe, it, expect } from 'vitest';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { RunProjectContext } from '../src/modules/project-context/types.js';
import { RunTrace } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';

/**
 * Hermetic coverage of how the review run injects project context documents: a fake container
 * and repository (own ports, cast), a real RunBus and a stub LLM that records its messages.
 */

const FRAMING = 'The documents below are this team\'s project rules and reference';
const APPROVE = { verdict: 'approve', summary: 'ok', score: 95, findings: [] };
const PATCH = '@@ -1,1 +1,2 @@\n line\n+added';

interface Harness {
  run: () => Promise<void>;
  llm: MockLLMProvider;
  bus: RunBus;
  traces: RunTrace[];
  collectCalls: unknown[][];
  logs: () => string[];
}

/**
 * Build an executor over fakes.
 * @param ctx What `projectContextForRun.collect` resolves to, or an Error to make it throw.
 * @param repoIntel The agent's repo-intel toggle.
 * @param afterCollect Runs right after `collect` has returned (to edit the fake source mid-run).
 */
function harness(
  ctx: RunProjectContext | Error,
  repoIntel = true,
  afterCollect?: () => void,
): Harness {
  const bus = new RunBus();
  const llm = new MockLLMProvider('openai', { structured: APPROVE });
  const traces: RunTrace[] = [];
  const collectCalls: unknown[][] = [];
  const container = {
    runBus: bus,
    llm: async () => llm,
    git: { diff: async () => { throw new Error('no clone'); } },
    skillsForAgent: { forAgent: async () => [] },
    intentForReview: async () => null,
    promptLog: { log: () => undefined },
    repoIntel: {
      getCallerSignatures: async () => [],
      getRepoMap: async () => ({ degraded: true, text: '', tokens: 0, cached: false }),
      getFileRank: async () => [],
    },
    projectContextForRun: {
      collect: async (...args: unknown[]) => {
        collectCalls.push(args);
        if (ctx instanceof Error) throw ctx;
        const snapshot = {
          documents: ctx.documents.map((d) => ({ ...d })),
          skipped: ctx.skipped.map((s) => ({ ...s })),
        };
        afterCollect?.();
        return snapshot;
      },
    },
  };
  const repo = {
    getPrFiles: async () => [{ path: 'a.ts', patch: PATCH }],
    insertReview: async () => ({ id: 'rev-1' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    saveRunTrace: async (_id: string, t: RunTrace) => void traces.push(t),
    completeAgentRun: async () => undefined,
  };
  const executor = new ReviewRunExecutor(
    container as unknown as Container,
    repo as unknown as ReviewRepository,
    {} as Container['agentsRepo'],
  );
  const agent = {
    id: 'agent-1',
    name: 'Agent',
    provider: 'openai',
    model: 'gpt-4.1',
    version: 1,
    systemPrompt: 'review',
    repoIntel,
    strategy: 'single-pass',
    ciFailOn: 'high',
  };
  const pull = { id: 'pr-1', repoId: 'repo-1', number: 7, title: 't', author: 'a', base: 'main', headSha: 'abc', body: null };
  const run = () =>
    executor.executeRuns(
      'ws-1',
      pull as never,
      { owner: 'o', name: 'n' } as never,
      [{ agent: agent as never, runId: 'run-1' }],
    );
  return { run, llm, bus, traces, collectCalls, logs: () => bus.buffer('run-1').map((e) => e.msg) };
}

/** The user message the stub LLM received on its first structured call. */
function userMessage(h: Harness): string {
  const call = h.llm.calls.find((c) => c.method === 'completeStructured');
  const messages = (call?.req as { messages: { role: string; content: string }[] }).messages;
  return messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
}

const docs: RunProjectContext = {
  documents: [{ path: 'docs/rules.md', text: 'Always validate input.', tokens: 12, type: 'docs', heading: 'Project docs' }],
  skipped: [{ path: 'docs/gone.md', reason: 'missing' }],
};

const twoTypes: RunProjectContext = {
  documents: [
    { path: 'specs/s.md', text: 'Spec text.', tokens: 3, type: 'specs', heading: 'Project specifications' },
    { path: 'docs/b.md', text: 'Doc B.', tokens: 2, type: 'docs', heading: 'Project docs' },
    { path: 'docs/a.md', text: 'Doc A.', tokens: 2, type: 'docs', heading: 'Project docs' },
  ],
  skipped: [],
};

/** Source labels of the untrusted blocks of a text, in order. */
function labelsOf(text: string): string[] {
  return [...text.matchAll(/<untrusted source="([^"]*)">/g)].map((m) => m[1] as string);
}

describe('review run project context', () => {
  it('SPEC-03 AC-8 AC-15 AC-16 AC-17 writes group headings in input order and specs_read in the section order', async () => {
    const h = harness(twoTypes);
    await h.run();
    const user = userMessage(h);
    expect(user.match(/^### .*$/gm)).toEqual(['### Project specifications', '### Project docs']);
    expect(user.indexOf('### Project specifications')).toBeLessThan(user.indexOf('<untrusted source="specs/s.md">'));
    expect(user.indexOf('### Project docs')).toBeLessThan(user.indexOf('<untrusted source="docs/b.md">'));
    const trace = h.traces[0]!;
    const specs = trace.prompt_assembly.specs as string;
    expect(specs.match(/^### .*$/gm)).toEqual(['### Project specifications', '### Project docs']);
    expect(labelsOf(specs)).toEqual(['specs/s.md', 'docs/b.md', 'docs/a.md']);
    expect(trace.specs_read).toEqual(labelsOf(specs));
    expect(trace.prompt_assembly.sections?.filter((s) => s.name === 'Project context')).toHaveLength(1);
  });

  it('SPEC-03 AC-14 adds no section and no heading lines without documents', async () => {
    const h = harness({ documents: [], skipped: [] });
    await h.run();
    const user = userMessage(h);
    expect(user).not.toContain('## Project context');
    expect(user).not.toMatch(/^### /m);
  });

  it('SPEC-03 AC-12 makes one structured call with and without grouped documents', async () => {
    const withDocs = harness(twoTypes);
    const without = harness({ documents: [], skipped: [] });
    await withDocs.run();
    await without.run();
    const count = (h: Harness) => h.llm.calls.filter((c) => c.method === 'completeStructured').length;
    expect(count(withDocs)).toBe(1);
    expect(count(without)).toBe(1);
  });

  it('SPEC-03 AC-18 keeps the RunTrace shape valid', async () => {
    const h = harness(twoTypes);
    await h.run();
    expect(RunTrace.safeParse(h.traces[0]).success).toBe(true);
  });

  it('injects the framing and the wrapped document (AC-61)', async () => {
    const h = harness(docs);
    await h.run();
    const user = userMessage(h);
    expect(user).toContain('## Project context');
    expect(user).toContain(FRAMING);
    expect(user).toContain('<untrusted source="docs/rules.md">');
    expect(user).toContain('Always validate input.');
  });

  it('records specs_read, specs_skipped and the assembled section in the trace (AC-59, 69, 70)', async () => {
    const h = harness(docs);
    await h.run();
    const trace = h.traces[0]!;
    expect(trace.specs_read).toEqual(['docs/rules.md']);
    expect(trace.specs_skipped).toEqual([{ path: 'docs/gone.md', reason: 'missing' }]);
    expect(trace.prompt_assembly.specs).toContain('docs/rules.md');
  });

  it('writes the live log lines without document text (AC-74, 75)', async () => {
    const h = harness(docs);
    await h.run();
    const logs = h.logs();
    expect(logs).toContain('Project context: 1 document(s), +12 tokens');
    expect(logs).toContain('Project context skipped: docs/gone.md (missing)');
    expect(logs.join('\n')).not.toContain('Always validate input.');
  });

  it('omits the section when there are no documents (AC-64)', async () => {
    const h = harness({ documents: [], skipped: [] });
    await h.run();
    expect(userMessage(h)).not.toContain('## Project context');
    expect(h.traces[0]!.specs_read).toEqual([]);
    expect(h.logs().some((m) => m.startsWith('Project context:'))).toBe(false);
  });

  it('makes the same number of LLM calls with and without documents (AC-65)', async () => {
    const withDocs = harness(docs);
    const without = harness({ documents: [], skipped: [] });
    await withDocs.run();
    await without.run();
    const count = (h: Harness) => h.llm.calls.filter((c) => c.method === 'completeStructured').length;
    expect(count(withDocs)).toBe(count(without));
  });

  it('injects whether repo intel is on or off (AC-67)', async () => {
    for (const on of [true, false]) {
      const h = harness(docs, on);
      await h.run();
      expect(userMessage(h)).toContain('<untrusted source="docs/rules.md">');
    }
  });

  it('collects once per run with workspace, agent and repo (AC-57, 58, 68)', async () => {
    const h = harness(docs);
    await h.run();
    expect(h.collectCalls).toEqual([['ws-1', 'agent-1', 'repo-1']]);
  });

  it('ignores attachment edits made after collect returned (AC-68)', async () => {
    const source: RunProjectContext = {
      documents: [{ path: 'docs/rules.md', text: 'Always validate input.', tokens: 12, type: 'docs', heading: 'Project docs' }],
      skipped: [],
    };
    const h = harness(source, true, () => {
      source.documents[0]!.text = 'EDITED AFTER COLLECT';
      source.documents.push({ path: 'docs/new.md', text: 'ADDED AFTER COLLECT', tokens: 5, type: 'docs', heading: 'Project docs' });
    });
    await h.run();
    const user = userMessage(h);
    expect(user).toContain('Always validate input.');
    expect(user).not.toContain('EDITED AFTER COLLECT');
    expect(user).not.toContain('ADDED AFTER COLLECT');
    expect(h.traces[0]!.specs_read).toEqual(['docs/rules.md']);
    expect(h.collectCalls).toHaveLength(1);
  });

  it('injects every document even above 4000 tokens (AC-66)', async () => {
    const big: RunProjectContext = {
      documents: [
        { path: 'a.md', text: 'AAA', tokens: 3000, type: 'docs', heading: 'Project docs' },
        { path: 'b.md', text: 'BBB', tokens: 3000, type: 'docs', heading: 'Project docs' },
      ],
      skipped: [],
    };
    const h = harness(big);
    await h.run();
    const user = userMessage(h);
    expect(user).toContain('<untrusted source="a.md">');
    expect(user).toContain('<untrusted source="b.md">');
    expect(h.logs()).toContain('Project context: 2 document(s), +6000 tokens');
  });

  it('reviews without context when collection throws', async () => {
    const h = harness(new Error('boom'));
    await h.run();
    expect(h.logs()).toContain('Project context unavailable — reviewing without it');
    expect(userMessage(h)).not.toContain('## Project context');
    expect(h.traces).toHaveLength(1);
  });
});
