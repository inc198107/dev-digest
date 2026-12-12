import { describe, it, expect } from 'vitest';
import type { EvalRunRecord } from '@devdigest/shared';
import { EvalRunsService } from '../src/modules/eval/application/runs-service.js';
import { InMemoryEvalCancelRegistry } from '../src/modules/eval/application/run-executor.js';
import type {
  EvalCaseStore,
  EvalRunStore,
  FrozenCaseSource,
  NewEvalRun,
} from '../src/modules/eval/application/ports.js';
import { AppError, ConfigError } from '../src/platform/errors.js';

const NOW = new Date('2026-01-15T10:00:00Z');
const AGENT = 'agent-1';

/**
 * @param n Case number.
 * @returns An active must_find case source.
 */
function source(n: number): FrozenCaseSource {
  return {
    case_id: `case-${n}`,
    name: `Case ${n}`,
    type: 'must_find',
    expectations: [{ file: 'a.ts', start_line: 2, end_line: 2, category: 'bug', must_mention: [] }],
    input_diff: 'diff',
    input_meta: { number: 1, repo_full_name: 'o/r', title: 'T', body: '', head_sha: 's' },
  };
}

/**
 * @param count Number of active cases the store holds.
 * @param opts Overrides: a draft case id, a failing LLM factory.
 * @returns The service plus the observable collaborators.
 */
function build(count: number, opts: { llmFails?: boolean } = {}) {
  const active = Array.from({ length: count }, (_, i) => source(i + 1));
  const tasks: (() => Promise<void>)[] = [];
  const inserted: NewEvalRun[] = [];
  const executed: string[] = [];
  const cases = {
    activeForRun: async () => active,
    getMany: async (_ws: string, ids: string[]) =>
      active
        .filter((c) => ids.includes(c.case_id))
        .map((c) => ({ id: c.case_id, agent_id: AGENT, status: 'active' as const })),
  } as unknown as EvalCaseStore;
  const runs = {
    hasRunning: async () => false,
    insertRunning: async (row: NewEvalRun) => {
      inserted.push(row);
      const run: EvalRunRecord = {
        id: 'run-1',
        agent_id: row.agentId,
        status: 'running',
        ran_at: row.ranAt.toISOString(),
        finished_at: null,
        cases_total: row.casesTotal,
        cases_done: 0,
        agent_version: row.configSnapshot.agent_version,
        model: row.configSnapshot.model,
        config_hash: row.configHash,
        dataset_fingerprint: row.datasetFingerprint,
        metrics: {} as EvalRunRecord['metrics'],
      };
      return { run };
    },
    finalizeIfRunning: async () => true,
  } as unknown as EvalRunStore;
  const service = new EvalRunsService({
    cases,
    runs,
    uow: { run: (w) => w({} as never) },
    agents: {
      get: async (_ws, id) =>
        id === AGENT
          ? {
              id,
              name: 'Agent',
              version: 2,
              provider: 'openrouter',
              model: 'm',
              strategy: null,
              system_prompt: 'sys',
            }
          : undefined,
      list: async () => [],
    },
    skills: { forAgent: async () => [] },
    llm: async () => {
      if (opts.llmFails) throw new ConfigError('no key');
      return {} as never;
    },
    executor: { execute: async (id) => void executed.push(id) },
    cancels: new InMemoryEvalCancelRegistry(),
    now: () => NOW,
    background: (task) => void tasks.push(task),
    logFailure: () => undefined,
  });
  return { service, active, tasks, inserted, executed };
}

describe('EvalRunsService.start (hermetic)', () => {
  it('SPEC-05 AC-56 returns a running run with cases_done 0 before the background task has run', async () => {
    const { service, tasks, executed } = build(2);
    const run = await service.start('ws', AGENT);

    /** The response is the `running` record and the loop has only been handed to `background`. */
    expect(run.status).toBe('running');
    /** No case has finished when the 202 response is built (AC-56). */
    expect(run.cases_done).toBe(0);
    /** cases_total equals the number of active cases included (AC-56). */
    expect(run.cases_total).toBe(2);
    /** The review loop is handed to background exactly once (AC-56). */
    expect(tasks).toHaveLength(1);
    /** The executor has not run before the background task is invoked (AC-56). */
    expect(executed).toEqual([]);

    await tasks[0]!();
    /** Running the background task executes the created run (AC-56). */
    expect(executed).toEqual(['run-1']);
  });

  it('SPEC-05 AC-57 editing a case after the start does not change the frozen included_cases', async () => {
    const { service, active, inserted } = build(1);
    await service.start('ws', AGENT);
    const stored = JSON.stringify(inserted[0]!.includedCases);

    active[0]!.expectations[0]!.start_line = 99;
    active[0]!.name = 'Renamed';

    /** The stored copy is deep and independent of the live case. */
    expect(JSON.stringify(inserted[0]!.includedCases)).toBe(stored);
    /** The frozen expectation keeps the original start line, not the later edit (AC-57). */
    expect(inserted[0]!.includedCases[0]!.expectations[0]!.start_line).toBe(2);
    /** The frozen case carries a 64-hex input fingerprint (AC-57). */
    expect(inserted[0]!.includedCases[0]!.input_fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('SPEC-05 AC-69 51 active cases are rejected with a 422 naming 50, one explicit id passes', async () => {
    const { service, tasks } = build(51);
    const err = (await service.start('ws', AGENT).catch((e: unknown) => e)) as AppError;

    /** More than 50 cases is a validation error and nothing is started. */
    expect(err).toBeInstanceOf(AppError);
    /** Too many cases is a validation error with status 422 (AC-69). */
    expect(err.statusCode).toBe(422);
    /** The message names the 50-case limit (AC-69). */
    expect(err.message).toContain('50');
    /** Nothing is started when the limit is exceeded (AC-69). */
    expect(tasks).toHaveLength(0);

    const run = await service.start('ws', AGENT, ['case-1']);
    /** An explicit case id narrows the run to that single case (AC-69). */
    expect(run.cases_total).toBe(1);
  });

  it('SPEC-05 AC-65 a missing provider key surfaces as config_error before any run is written', async () => {
    const { service, inserted, tasks } = build(1, { llmFails: true });
    const err = (await service.start('ws', AGENT).catch((e: unknown) => e)) as AppError;

    /** The key check precedes the insert. */
    expect(err.code).toBe('config_error');
    /** No run row is written when the key check fails (AC-65). */
    expect(inserted).toHaveLength(0);
    /** No background task is queued when the key check fails (AC-65). */
    expect(tasks).toHaveLength(0);
  });
});
