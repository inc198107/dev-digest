import { describe, it, expect } from 'vitest';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import { ReviewRunControl } from '../src/modules/reviews/application/run-control.js';
import { ReviewRunQueue } from '../src/modules/reviews/application/run-queue.js';
import type { RunStatusStore } from '../src/modules/reviews/ports.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { Review, RunTrace, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';

/**
 * Hermetic coverage of the multi-agent run executor (SPEC-06 AC-18..AC-27): fakes for the
 * container and the repository (own ports, cast), a real RunBus, a real queue and a counting,
 * gateable LLM. No database, no network.
 */

const APPROVE: Review = { verdict: 'approve', summary: 'ok', score: 95, findings: [] };
const PATCH = '@@ -1,1 +1,2 @@\n line\n+added';

/** A review with one finding on an added line (kept) and one off the diff (dropped by grounding). */
const WITH_DROPPED: Review = {
  verdict: 'request_changes',
  summary: 'two findings',
  score: 40,
  findings: [
    {
      id: 'f-ok',
      severity: 'WARNING',
      category: 'bug',
      title: 'Kept finding',
      file: 'a.ts',
      start_line: 2,
      end_line: 2,
      rationale: 'on the diff',
      confidence: 0.9,
      kind: 'finding',
    },
    {
      id: 'f-gone',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding',
      file: 'a.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'not on the diff',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

/** Which agent (0-based) a request belongs to, read from the `SYS-<n>` marker of its system prompt. */
function agentIndexOf(req: StructuredRequest<unknown>): number {
  const text = req.messages.map((m) => m.content).join('\n');
  const found = /SYS-(\d+)/.exec(text);
  return found ? Number(found[1]) : -1;
}

/** A mock model that counts in-flight calls and can hold every call at a gate until released. */
class GatedLLM extends MockLLMProvider {
  inFlight = 0;
  maxInFlight = 0;
  started: number[] = [];
  private gated: boolean;
  private releases = new Map<number, () => void>();
  private reachedWaiters: { n: number; resolve: () => void }[] = [];

  constructor(structured: unknown, gated: boolean) {
    super('openai', { structured });
    this.gated = gated;
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const index = agentIndexOf(req as StructuredRequest<unknown>);
    this.started.push(index);
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    for (const w of this.reachedWaiters.filter((x) => this.started.length >= x.n)) w.resolve();
    if (this.gated) await new Promise<void>((resolve) => this.releases.set(index, resolve));
    this.inFlight -= 1;
    return super.completeStructured(req);
  }

  /** Resolves once `n` model calls have started. */
  reached(n: number): Promise<void> {
    if (this.started.length >= n) return Promise.resolve();
    return new Promise((resolve) => this.reachedWaiters.push({ n, resolve }));
  }

  /** Lets the held call of one agent continue. */
  release(index: number): void {
    this.releases.get(index)?.();
  }

  /** Lets every held call continue and stops gating later ones. */
  releaseAll(): void {
    this.gated = false;
    for (const resolve of this.releases.values()) resolve();
  }
}

/** A model whose every call fails like an HTTP 429. */
class RateLimitedLLM extends MockLLMProvider {
  override async completeStructured<T>(): Promise<StructuredResult<T>> {
    throw Object.assign(new Error('429 Too Many Requests'), { status: 429 });
  }
}

/** In-memory stand-in for the review repository: only what the executor and the control use. */
class FakeRepo {
  status = new Map<string, string>();
  errors = new Map<string, string | null>();
  traces = new Map<string, RunTrace>();
  events: string[] = [];
  reviews = 0;
  parentCalls = 0;
  failPrFiles = false;

  constructor(
    runIds: string[],
    private parent: string | null,
  ) {
    for (const id of runIds) this.status.set(id, 'running');
  }

  getPrFiles = async () => {
    if (this.failPrFiles) throw new Error('db is down');
    return [{ path: 'a.ts', patch: PATCH }];
  };
  insertReview = async () => {
    this.reviews += 1;
    return { id: `rev-${this.reviews}` };
  };
  insertFindings = async () => [];
  markReviewed = async () => undefined;
  saveRunTrace = async (id: string, trace: RunTrace) => {
    this.traces.set(id, trace);
    this.events.push(`trace:${id}`);
  };
  completeAgentRun = async (id: string, v: { status: string; error?: string | null }) => {
    if (this.status.get(id) !== 'running') return false;
    this.status.set(id, v.status);
    this.errors.set(id, v.error ?? null);
    this.events.push(`final:${id}`);
    return true;
  };
  runExistsInWorkspace = async (_ws: string, id: string) => this.status.has(id);
  cancelRunIfRunning = async (_ws: string, id: string) => {
    if (this.status.get(id) !== 'running') return false;
    this.status.set(id, 'cancelled');
    return true;
  };
  multiAgentRunIdOf = async () => this.parent;
  completeMultiAgentRunIfDone = async () => {
    this.parentCalls += 1;
    this.events.push('parent');
    return [...this.status.values()].every((s) => s !== 'running');
  };
}

interface Options {
  agents: number;
  gated?: boolean;
  structured?: Review;
  /** Provider per agent index; defaults to `openai`. */
  providers?: string[];
  failPrFiles?: boolean;
  multiAgentRunId?: string | null;
}

/** Build an executor over fakes for N agents; `run()` executes them, `control` cancels them. */
function harness(opts: Options) {
  const bus = new RunBus();
  const queue = new ReviewRunQueue();
  const llm = new GatedLLM(opts.structured ?? APPROVE, opts.gated ?? false);
  const limited = new RateLimitedLLM('openai');
  const jobs = Array.from({ length: opts.agents }, (_, i) => ({
    runId: `run-${i}`,
    agent: {
      id: `agent-${i}`,
      name: `Agent ${i}`,
      provider: opts.providers?.[i] ?? 'openai',
      model: 'gpt-4.1',
      version: 1,
      systemPrompt: `review SYS-${i}`,
      repoIntel: false,
      strategy: 'single-pass',
      ciFailOn: 'high',
    },
  }));
  const repo = new FakeRepo(
    jobs.map((j) => j.runId),
    opts.multiAgentRunId === undefined ? 'multi-1' : opts.multiAgentRunId,
  );
  repo.failPrFiles = opts.failPrFiles ?? false;
  const counts = { diff: 0, intent: 0, llmResolved: 0 };
  const container = {
    runBus: bus,
    reviewRunQueue: queue,
    llm: async (provider: string) => {
      counts.llmResolved += 1;
      if (provider === 'anthropic') throw new Error('missing key for anthropic');
      return provider === 'openrouter' ? limited : llm;
    },
    git: {
      diff: async () => {
        counts.diff += 1;
        throw new Error('no clone');
      },
    },
    skillsForAgent: { forAgent: async () => [] },
    intentForReview: async () => {
      counts.intent += 1;
      return null;
    },
    promptLog: { log: () => undefined },
    repoIntel: {
      getCallerSignatures: async () => [],
      getRepoMap: async () => ({ degraded: true, text: '', tokens: 0, cached: false }),
      getFileRank: async () => [],
    },
    projectContextForRun: { collect: async () => ({ documents: [], skipped: [] }) },
  };
  const executor = new ReviewRunExecutor(
    container as unknown as Container,
    repo as unknown as ReviewRepository,
    {} as Container['agentsRepo'],
  );
  const pull = { id: 'pr-1', repoId: 'repo-1', number: 7, title: 't', author: 'a', base: 'main', headSha: 'abc', body: null };
  const run = () =>
    executor.executeRuns(
      'ws-1',
      pull as never,
      { owner: 'o', name: 'n' } as never,
      jobs as never,
      undefined,
      { multiAgentRunId: opts.multiAgentRunId === undefined ? 'multi-1' : opts.multiAgentRunId },
    );
  const control = new ReviewRunControl({ bus, queue, store: repo as unknown as RunStatusStore });
  return { run, llm, repo, bus, queue, control, counts, jobs };
}

/** Lets pending microtasks and a few macrotasks run. */
async function settleTicks(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
}

describe('multi-agent run executor', () => {
  it('SPEC-06 AC-18 AC-19 runs at most 4 agents at once and starts the waiting ones in request order', async () => {
    const h = harness({ agents: 6, gated: true });
    const running = h.run();
    await h.llm.reached(4);
    await settleTicks();
    /** The fifth and sixth agents wait: only four model calls are in flight. */
    expect(h.llm.started).toEqual([0, 1, 2, 3]);
    h.llm.release(0);
    await h.llm.reached(5);
    /** The next agent in request order took the freed slot. */
    expect(h.llm.started).toEqual([0, 1, 2, 3, 4]);
    h.llm.release(1);
    await h.llm.reached(6);
    h.llm.releaseAll();
    await running;
    /** Never more than the cap in flight, and the start order is the request order. */
    expect(h.llm.maxInFlight).toBeLessThanOrEqual(4);
    /** Agents start strictly in request order, so a slow agent cannot be overtaken by a later one in the queue (AC-19). */
    expect(h.llm.started).toEqual([0, 1, 2, 3, 4, 5]);
    /** Every run finished. */
    expect([...h.repo.status.values()]).toEqual(Array(6).fill('done'));
  });

  it('SPEC-06 AC-20 loads the diff and the intent once for three agents', async () => {
    const h = harness({ agents: 3 });
    await h.run();
    /** One `git.diff` attempt and one intent resolution for the whole request. */
    expect(h.counts.diff).toBe(1);
    /** The PR intent is resolved once for the whole request, not once per agent (AC-20). */
    expect(h.counts.intent).toBe(1);
    /** Each agent still made its own model call. */
    expect(h.llm.started.slice().sort()).toEqual([0, 1, 2]);
  });

  it('SPEC-06 AC-21 isolates a missing key and a 429 from the agent that succeeds', async () => {
    const h = harness({ agents: 3, providers: ['anthropic', 'openrouter', 'openai'] });
    await h.run();
    /** The two failures do not stop the third agent. */
    expect([h.repo.status.get('run-0'), h.repo.status.get('run-1'), h.repo.status.get('run-2')]).toEqual([
      'failed',
      'failed',
      'done',
    ]);
    /** Each failure keeps its own reason. */
    expect(h.repo.errors.get('run-0')).toContain('missing key');
    /** The rate-limited run records its own HTTP 429 reason, not the other agent's missing-key text (AC-21). */
    expect(h.repo.errors.get('run-1')).toContain('429');
  });

  it('SPEC-06 AC-22 cancelling a running agent leaves the others done and itself cancelled', async () => {
    const h = harness({ agents: 3, gated: true });
    const running = h.run();
    await h.llm.reached(3);
    const cancelled = await h.control.cancel('ws-1', 'run-0');
    h.llm.releaseAll();
    await running;
    /** The cancel reports that a run was stopped. */
    expect(cancelled).toBe(true);
    /** The cancelled run is not overwritten with `done`; the other two finish. */
    expect([h.repo.status.get('run-0'), h.repo.status.get('run-1'), h.repo.status.get('run-2')]).toEqual([
      'cancelled',
      'done',
      'done',
    ]);
    /** No review of the cancelled run was saved. */
    expect(h.repo.reviews).toBe(2);
  });

  it('SPEC-06 AC-23 a cancelled waiting agent never starts and never calls the model', async () => {
    const h = harness({ agents: 6, gated: true });
    const running = h.run();
    await h.llm.reached(4);
    /** Agent 4 still waits for a slot when it is cancelled. */
    expect(h.queue.isQueued('run-4')).toBe(true);
    await h.control.cancel('ws-1', 'run-4');
    h.llm.releaseAll();
    await running;
    /** Five model calls only: the cancelled agent never reached the model. */
    expect(h.llm.started.slice().sort()).toEqual([0, 1, 2, 3, 5]);
    /** Its provider was not even resolved. */
    expect(h.counts.llmResolved).toBe(5);
    /** The run stays cancelled and its trace says why it never started. */
    expect(h.repo.status.get('run-4')).toBe('cancelled');
    /** The trace of a never-started run explains why it has no model call (AC-23). */
    expect(h.repo.traces.get('run-4')?.log.some((l) => l.msg === 'Cancelled before start')).toBe(true);
    /** The other agents are done. */
    expect(['run-0', 'run-1', 'run-2', 'run-3', 'run-5'].map((id) => h.repo.status.get(id))).toEqual(
      Array(5).fill('done'),
    );
  });

  it('SPEC-06 AC-24 a diff that fails to load fails every run with the same text', async () => {
    const h = harness({ agents: 3, failPrFiles: true });
    await h.run();
    /** Every run failed and none called the model. */
    expect([...h.repo.status.values()]).toEqual(['failed', 'failed', 'failed']);
    /** When the shared diff fails to load, no agent reaches the model, so no tokens are spent (AC-24). */
    expect(h.llm.started).toEqual([]);
    /** One shared reason. */
    expect(new Set(h.repo.errors.values()).size).toBe(1);
    /** The shared failure text names the diff load and the underlying cause, so the user sees why every column failed (AC-24). */
    expect(h.repo.errors.get('run-0')).toBe('Failed to load PR diff: db is down');
    /** The parent is completed after the failure too. */
    expect(h.repo.parentCalls).toBeGreaterThan(0);
  });

  it('SPEC-06 AC-25 keeps tokens, cost, grounding and the dropped-finding line in the trace', async () => {
    const h = harness({ agents: 1, structured: WITH_DROPPED });
    await h.run();
    const trace = h.repo.traces.get('run-0')!;
    /** Usage, cost and the grounding summary are recorded. */
    expect(trace.stats.tokens_in).toBeGreaterThan(0);
    /** Output tokens are recorded in the run trace, so per-agent usage is visible (AC-25). */
    expect(trace.stats.tokens_out).toBeGreaterThan(0);
    /** Cost is recorded in the run trace, so the multi-agent total can be summed (AC-25). */
    expect(trace.stats.cost_usd).toBeGreaterThan(0);
    /** The grounding summary shows that one of the two findings survived the gate (AC-25). */
    expect(trace.stats.grounding).toBe('1/2 passed');
    /** The dropped finding has its own log line with the title. */
    expect(trace.log.some((l) => l.msg.startsWith('grounding dropped "Phantom finding"'))).toBe(true);
  });

  it('SPEC-06 AC-26 keeps another agent\'s lines out of a run\'s trace and Live log', async () => {
    const h = harness({ agents: 2 });
    await h.run();
    const own = h.repo.traces.get('run-0')!.log.map((l) => l.msg);
    const live = h.bus.buffer('run-0').map((e) => e.msg);
    /** The run's own start line is there. */
    expect(own).toContain('Starting review with agent "Agent 0" (openai/gpt-4.1)');
    /** Nothing mentions the other agent, in the trace or in the stream. */
    expect(own.some((m) => m.includes('Agent 1'))).toBe(false);
    /** The Live log stream of one run never carries another agent's messages when runs execute in parallel (AC-26). */
    expect(live.some((m) => m.includes('Agent 1'))).toBe(false);
  });

  it('SPEC-06 AC-27 completes the multi-agent run after the last final status write', async () => {
    const h = harness({ agents: 3 });
    await h.run();
    const lastFinal = Math.max(...h.repo.events.map((e, i) => (e.startsWith('final:') ? i : -1)));
    /** The parent is completed after every run reached its final status. */
    expect(h.repo.events.lastIndexOf('parent')).toBeGreaterThan(lastFinal);
  });

  it('SPEC-06 AC-27 does not touch a parent for a single-agent request', async () => {
    const h = harness({ agents: 1, multiAgentRunId: null });
    await h.run();
    /** No multi-agent run, nothing to complete. */
    expect(h.repo.parentCalls).toBe(0);
    /** A single-agent request still runs and finishes normally without a parent row (AC-27). */
    expect(h.repo.status.get('run-0')).toBe('done');
  });

  it('SPEC-06 AC-18 forgets finished runs in the queue', async () => {
    const h = harness({ agents: 2 });
    await h.run();
    /** Nothing stays tracked after the request ends. */
    expect(h.queue.isActive('run-0')).toBe(false);
    /** The second run is forgotten as well, so the queue does not leak entries between requests (AC-18). */
    expect(h.queue.isActive('run-1')).toBe(false);
  });
});
