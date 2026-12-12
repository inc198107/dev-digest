import { describe, it, expect } from 'vitest';
import type {
  EvalConfigSnapshot,
  EvalRun,
  EvalRunStatus,
  LLMProvider,
  Review,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import {
  EvalRunExecutor,
  InMemoryEvalCancelRegistry,
} from '../src/modules/eval/application/run-executor.js';
import type {
  EvalRunStore,
  EvalUnitOfWork,
  FrozenCase,
  NewEvalResult,
  PositionedResult,
} from '../src/modules/eval/application/ports.js';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';

const RUN_ID = 'run-1';
const NOW = new Date('2026-01-15T10:00:00Z');
const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n a\n+b\n c';

const SNAPSHOT: EvalConfigSnapshot = {
  agent_version: 3,
  provider: 'openrouter',
  model: 'frozen/model',
  strategy: 'single-pass',
  system_prompt: 'FROZEN SYSTEM PROMPT',
  skills: [{ name: 'sk', version: 1, text: 'SKILL BLOCK TEXT' }],
};

/**
 * @param n Case number, used in id, name and title.
 * @returns A frozen must_find case expecting a bug at a.ts line 2.
 */
function frozenCase(n: number): FrozenCase {
  return {
    case_id: `case-${n}`,
    name: `Case ${n}`,
    type: 'must_find',
    expectations: [
      { file: 'a.ts', start_line: 2, end_line: 2, category: 'bug', must_mention: [] },
    ],
    input_diff: DIFF,
    input_meta: {
      number: 7,
      repo_full_name: 'o/r',
      title: `Frozen title ${n}`,
      body: `Frozen body ${n}`,
      head_sha: 'abc',
    },
    input_fingerprint: `fp-${n}`,
  };
}

/**
 * @param lines Start and end line of the single finding.
 * @returns A structured review with one finding at a.ts.
 */
function reviewAt(...lines: [number, number][]): Review {
  return {
    verdict: 'comment',
    summary: 's',
    score: 80,
    findings: lines.map(([start, end], i) => ({
      id: `f${i}`,
      severity: 'WARNING' as const,
      category: 'bug' as const,
      title: 'Problem',
      file: 'a.ts',
      start_line: start,
      end_line: end,
      rationale: 'why',
      confidence: 0.9,
      kind: 'finding' as const,
    })),
  };
}

/** Counting fake provider: records every request, answers through `respond`. */
class FakeLlm implements LLMProvider {
  readonly id = 'openrouter' as const;
  readonly requests: StructuredRequest<unknown>[] = [];

  /**
   * @param respond Receives the 1-based call number; returns or throws the model's answer.
   */
  constructor(private readonly respond: (call: number) => Review | Promise<Review>) {}

  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.requests.push(req as StructuredRequest<unknown>);
    const data = (await this.respond(this.requests.length)) as unknown as T;
    return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0.01, raw: '{}', attempts: 1 };
  }
}

/**
 * Build an executor over in-memory fakes of the run store and the unit of work.
 *
 * @param cases Frozen cases of the run.
 * @param respond The model's answer by call number; gets the harness to flip run state.
 * @returns The executor, the fake model and the observable state.
 */
function build(cases: FrozenCase[], respond: (call: number, h: Harness) => Review | Promise<Review>) {
  const h: Harness = {
    status: 'running',
    results: [],
    aggregates: [],
    finalized: [],
    cancels: new InMemoryEvalCancelRegistry(),
    llm: undefined as unknown as FakeLlm,
  };
  h.llm = new FakeLlm((call) => respond(call, h));
  const runs = {
    forExecution: async () => ({
      workspaceId: 'ws',
      agentId: 'ag',
      snapshot: SNAPSHOT,
      included: cases,
    }),
    statusOf: async () => h.status,
    finalizeIfRunning: async (_id: string, status: EvalRunStatus) => {
      if (h.status !== 'running') return false;
      h.status = status;
      h.finalized.push(status);
      return true;
    },
  } as unknown as EvalRunStore;
  const uow: EvalUnitOfWork = {
    run: (work) =>
      work({
        lockRun: async () => h.status,
        insertResultIfRunning: async (_id: string, result: NewEvalResult) => {
          if (h.status !== 'running') return false;
          h.results.push(result);
          return true;
        },
        listResultsForMetrics: async () => h.results as unknown as PositionedResult[],
        writeAggregates: async (_id: string, metrics: EvalRun, done: number) => {
          h.aggregates.push({ metrics, done });
        },
        getPairs: async () => undefined,
        setPairs: async () => undefined,
      }),
  };
  const executor = new EvalRunExecutor({
    runs,
    uow,
    llm: async () => h.llm,
    parseDiff: parseUnifiedDiff,
    cancels: h.cancels,
    now: () => NOW,
  });
  return { executor, h };
}

interface Harness {
  status: EvalRunStatus;
  results: NewEvalResult[];
  aggregates: { metrics: EvalRun; done: number }[];
  finalized: EvalRunStatus[];
  cancels: InMemoryEvalCancelRegistry;
  llm: FakeLlm;
}

describe('EvalRunExecutor (hermetic, real reviewPullRequest, fake provider)', () => {
  it('SPEC-05 AC-61 each case reviews its frozen diff, title and body with the snapshot prompt and no repo-intel sections', async () => {
    const { executor, h } = build([frozenCase(1)], () => reviewAt([2, 2]));
    await executor.execute(RUN_ID);

    const req = h.llm.requests[0]!;
    const system = req.messages.find((m) => m.role === 'system')!.content;
    const user = req.messages.find((m) => m.role === 'user')!.content;
    /** The prompt carries the frozen inputs and the snapshot's system prompt and skills. */
    expect(req.model).toBe('frozen/model');
    expect(system).toContain('FROZEN SYSTEM PROMPT');
    expect(user).toContain('Frozen title 1');
    expect(user).toContain('Frozen body 1');
    expect(user).toContain('+b');
    expect(user).toContain('SKILL BLOCK TEXT');
    /** Repo map, callers, intent and project context are never passed. */
    for (const heading of ['## Repo skeleton', '## Callers of changed symbols', '## PR intent', '## Project context']) {
      expect(user).not.toContain(heading);
    }
  });

  it('SPEC-05 AC-62 cases are reviewed strictly one after another in position order', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const { executor, h } = build([frozenCase(1), frozenCase(2), frozenCase(3)], async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return reviewAt([2, 2]);
    });
    await executor.execute(RUN_ID);

    /** The order of model calls equals the order of cases, never overlapping. */
    expect(maxInFlight).toBe(1);
    const titles = h.llm.requests.map((r) => /Frozen title (\d)/.exec(r.messages[1]!.content)![1]);
    expect(titles).toEqual(['1', '2', '3']);
    expect(h.results.map((r) => r.position)).toEqual([0, 1, 2]);
  });

  it('SPEC-05 AC-75 a cancel during the second case drops its result and never starts the third', async () => {
    const { executor, h } = build([frozenCase(1), frozenCase(2), frozenCase(3)], (call, hh) => {
      if (call === 2) {
        hh.status = 'cancelled';
        hh.cancels.request(RUN_ID);
      }
      return reviewAt([2, 2]);
    });
    await executor.execute(RUN_ID);

    /** Only the first case is stored, the model was called twice, nobody finalized the run. */
    expect(h.results.map((r) => r.position)).toEqual([0]);
    expect(h.llm.requests).toHaveLength(2);
    expect(h.finalized).toEqual([]);
    expect(h.cancels.isRequested(RUN_ID)).toBe(false);
  });

  it('SPEC-05 AC-75 the in-memory flag alone stops the loop after the current case', async () => {
    const { executor, h } = build([frozenCase(1), frozenCase(2)], (call, hh) => {
      if (call === 1) hh.cancels.request(RUN_ID);
      return reviewAt([2, 2]);
    });
    await executor.execute(RUN_ID);

    /** The first case's result is written (flag was raised after its checkpoint); the loop then stops. */
    expect(h.llm.requests).toHaveLength(1);
    expect(h.finalized).toEqual([]);
  });

  it('SPEC-05 AC-76 AC-77 a throwing case becomes an error result with its message and the run goes on', async () => {
    const { executor, h } = build([frozenCase(1), frozenCase(2), frozenCase(3)], (call) => {
      if (call === 2) throw new Error('model exploded');
      return reviewAt([2, 2]);
    });
    await executor.execute(RUN_ID);

    /** The second case is `error` with the message, the third still ran, the run is `done`. */
    expect(h.results.map((r) => r.status)).toEqual(['passed', 'error', 'passed']);
    expect(h.results[1]!.error).toBe('model exploded');
    expect(h.results[1]!.pairs).toEqual([]);
    expect(h.finalized).toEqual(['done']);
    expect(h.aggregates.map((a) => a.done)).toEqual([1, 2, 3]);
  });

  it('SPEC-05 AC-78 a run whose every case errored ends failed', async () => {
    const { executor, h } = build([frozenCase(1), frozenCase(2)], () => {
      throw new Error('down');
    });
    await executor.execute(RUN_ID);

    /** No case was scored, so the final status is `failed`. */
    expect(h.results.map((r) => r.status)).toEqual(['error', 'error']);
    expect(h.finalized).toEqual(['failed']);
  });

  it('SPEC-05 AC-81 AC-91 AC-92 a finding outside the hunk is dropped, counted and never paired', async () => {
    const { executor, h } = build([frozenCase(1)], () => reviewAt([2, 2], [90, 91]));
    await executor.execute(RUN_ID);

    /** returned = kept + dropped; the dropped finding has no pair and is not stored. */
    const r = h.results[0]!;
    expect(r.returned_count).toBe(2);
    expect(r.dropped_count).toBe(1);
    expect(r.findings).toHaveLength(1);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0]).toMatchObject({ kind: 'match', expectation_index: 0, finding_index: 0 });
    expect(r.status).toBe('passed');
    expect(h.aggregates.at(-1)!.metrics.invalid_citations).toBe(1);
  });

  it('SPEC-05 AC-75 a run that is no longer running stops before any model call', async () => {
    const { executor, h } = build([frozenCase(1)], () => reviewAt([2, 2]));
    h.status = 'cancelled';
    await executor.execute(RUN_ID);

    /** The status check precedes the first case. */
    expect(h.llm.requests).toHaveLength(0);
    expect(h.results).toEqual([]);
  });
});
