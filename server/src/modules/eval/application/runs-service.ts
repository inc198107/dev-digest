import type {
  EvalCompare,
  EvalDashboard,
  EvalRunDetail,
  EvalRunHistory,
  EvalRunRecord,
  EvalVerdictBody,
} from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../../platform/errors.js';
import { EVAL_MAX_CASES_PER_RUN, EVAL_RECENT_RUNS } from '../constants.js';
import { caseChanged, compareRuns } from '../domain/compare.js';
import { datasetFingerprint, configHash, inputFingerprint } from '../domain/hashing.js';
import {
  deltasPp,
  lastKnownCost,
  pickHeadline,
  previousHeadline,
  trendPoints,
} from '../domain/history.js';
import { aggregateRun } from '../domain/metrics.js';
import { buildConfigSnapshot } from '../domain/snapshot.js';
import type { RunForHistory } from '../domain/types.js';
import { applyVerdict } from '../domain/verdict.js';
import type {
  Background,
  Clock,
  EvalAgentDirectory,
  EvalCancelRegistry,
  EvalCaseStore,
  EvalLlmFactory,
  EvalRunExecution,
  EvalRunStore,
  EvalSkillSource,
  EvalUnitOfWork,
  FrozenCase,
} from './ports.js';

/** Narrow dependencies of {@link EvalRunsService}. */
export interface EvalRunsServiceDeps {
  cases: EvalCaseStore;
  runs: EvalRunStore;
  uow: EvalUnitOfWork;
  agents: EvalAgentDirectory;
  skills: EvalSkillSource;
  llm: EvalLlmFactory;
  executor: EvalRunExecution;
  cancels: EvalCancelRegistry;
  now: Clock;
  background: Background;
  /** Reports an unexpected executor failure; receives the run id only. */
  logFailure: (runId: string) => void;
}

/**
 * @param record A run record.
 * @returns The record in the shape the history functions read.
 */
function forHistory(record: EvalRunRecord): RunForHistory {
  return {
    id: record.id,
    status: record.status,
    ran_at: record.ran_at,
    agent_version: record.agent_version,
    dataset_fingerprint: record.dataset_fingerprint,
    metrics: record.metrics,
  };
}

/**
 * Use cases of eval runs: start, cancel, history, detail, verdicts, dashboard and compare
 * (SPEC-05 S-runs). Every method is scoped by workspace.
 */
export class EvalRunsService {
  /**
   * @param deps Ports the service reads and writes through.
   */
  constructor(private readonly deps: EvalRunsServiceDeps) {}

  /**
   * Start a run, checks in the order of plan D28, and hand its loop to `background`.
   *
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param caseIds Optional subset of case ids (AC-53).
   * @returns The new `running` run (AC-56).
   * @throws NotFoundError for an unknown agent, or a case that is unknown or of another agent.
   * @throws ValidationError for a draft case, no active cases, or more than 50 cases.
   * @throws ConflictError when the agent already has a running run.
   * @throws ConfigError when the provider key is missing (nothing is written).
   */
  async start(ws: string, agentId: string, caseIds?: string[]): Promise<EvalRunRecord> {
    const { cases, runs, agents, skills } = this.deps;
    const agent = await agents.get(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');

    const active = await cases.activeForRun(ws, agentId);
    let selected = active;
    if (caseIds) {
      const ids = [...new Set(caseIds)];
      const refs = await cases.getMany(ws, ids);
      const byId = new Map(refs.map((r) => [r.id, r]));
      for (const id of ids) {
        const ref = byId.get(id);
        if (!ref || ref.agent_id !== agentId) throw new NotFoundError('Eval case not found');
      }
      if (refs.some((r) => r.status === 'draft')) {
        throw new ValidationError('A draft case cannot be run; confirm it first');
      }
      const wanted = new Set(ids);
      selected = active.filter((c) => wanted.has(c.case_id));
      if (selected.length !== ids.length) throw new NotFoundError('Eval case not found');
    }
    if (selected.length === 0) throw new ValidationError('The agent has no active eval cases');
    if (selected.length > EVAL_MAX_CASES_PER_RUN) {
      throw new ValidationError(`A run can include at most ${EVAL_MAX_CASES_PER_RUN} cases`);
    }
    if (await runs.hasRunning(ws, agentId)) {
      throw new ConflictError('An eval run is already running for this agent');
    }

    const snapshot = buildConfigSnapshot(agent, await skills.forAgent(ws, agentId));
    await this.deps.llm(snapshot.provider);

    const included: FrozenCase[] = selected.map((c) => ({
      ...structuredClone(c),
      input_fingerprint: inputFingerprint(c),
    }));
    const inserted = await runs.insertRunning({
      workspaceId: ws,
      agentId,
      casesTotal: included.length,
      configSnapshot: snapshot,
      configHash: configHash(snapshot),
      datasetFingerprint: datasetFingerprint(included),
      includedCases: included,
      ranAt: this.deps.now(),
    });
    if ('conflict' in inserted) {
      throw new ConflictError('An eval run is already running for this agent');
    }
    const runId = inserted.run.id;
    this.deps.background(async () => {
      try {
        await this.deps.executor.execute(runId);
      } catch {
        this.deps.logFailure(runId);
        await this.deps.runs.finalizeIfRunning(runId, 'failed', this.deps.now());
      }
    });
    return inserted.run;
  }

  /**
   * Cancel a running run (D3, D16); a finished run is returned unchanged.
   *
   * @param ws Workspace id.
   * @param runId Run id.
   * @returns The run record after the call.
   * @throws NotFoundError when the run is not in the workspace.
   */
  async cancel(ws: string, runId: string): Promise<EvalRunRecord> {
    const { runs, cancels, now } = this.deps;
    const record = await runs.getRecord(ws, runId);
    if (!record) throw new NotFoundError('Eval run not found');
    if (record.status !== 'running') return record;
    cancels.request(runId);
    const cancelled = await runs.cancelIfRunning(ws, runId, now());
    if (!cancelled) cancels.clear(runId);
    return (await runs.getRecord(ws, runId)) ?? record;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Runs newest first with headline, previous, deltas, trend and last known cost.
   * @throws NotFoundError when the agent is unknown.
   */
  async history(ws: string, agentId: string): Promise<EvalRunHistory> {
    const agent = await this.deps.agents.get(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const records = await this.deps.runs.listByAgent(ws, agentId);
    const all = records.map(forHistory);
    const headline = pickHeadline(all);
    const previous = previousHeadline(all);
    const doneChrono = all.filter((r) => r.status === 'done').reverse();
    return {
      runs: records,
      headline: headline?.metrics ?? null,
      previous: previous?.metrics ?? null,
      deltas: headline && previous ? deltasPp(headline.metrics, previous.metrics) : null,
      trend: trendPoints(doneChrono),
      last_known_cost_usd: lastKnownCost(all),
    };
  }

  /**
   * @param ws Workspace id.
   * @param runId Run id.
   * @returns The run with its snapshot and results, each with `case_changed` (AC-108).
   * @throws NotFoundError when the run is not in the workspace.
   */
  async detail(ws: string, runId: string): Promise<EvalRunDetail> {
    const stored = await this.deps.runs.getDetail(ws, runId);
    if (!stored) throw new NotFoundError('Eval run not found');
    const caseIds = [...new Set(stored.results.flatMap((r) => (r.case_id ? [r.case_id] : [])))];
    const live = await this.deps.cases.liveExpectations(ws, caseIds);
    return {
      ...stored,
      results: stored.results.map((r) => ({
        ...r,
        case_changed: caseChanged(r.expectations, r.case_id ? live.get(r.case_id) : undefined),
      })),
    };
  }

  /**
   * Store or clear the verdict of one pair and recompute the run aggregates in one transaction;
   * mechanical fields never change (AC-99..AC-101).
   *
   * @param ws Workspace id.
   * @param runId Run id.
   * @param body Result id, pair index and verdict.
   * @returns The updated run detail.
   * @throws NotFoundError when the run or the result is missing.
   * @throws ValidationError when the verdict does not fit the pair.
   */
  async setVerdict(ws: string, runId: string, body: EvalVerdictBody): Promise<EvalRunDetail> {
    const record = await this.deps.runs.getRecord(ws, runId);
    if (!record) throw new NotFoundError('Eval run not found');
    await this.deps.uow.run(async (tx) => {
      await tx.lockRun(runId);
      const pairs = await tx.getPairs(runId, body.result_id);
      if (!pairs) throw new NotFoundError('Eval result not found');
      const applied = applyVerdict(pairs, body.pair_index, body.verdict);
      if (!applied.ok) throw new ValidationError(applied.message);
      await tx.setPairs(body.result_id, applied.value);
      const all = await tx.listResultsForMetrics(runId);
      await tx.writeAggregates(runId, aggregateRun(all), all.length);
    });
    return this.detail(ws, runId);
  }

  /**
   * @param ws Workspace id.
   * @returns One row per agent in the Agents list order, plus the most recent runs (AC-125..AC-128).
   */
  async dashboard(ws: string): Promise<EvalDashboard> {
    const { agents, runs } = this.deps;
    const list = await agents.list(ws);
    const [doneChrono, recent] = await Promise.all([
      runs.listDoneChrono(ws, list.map((a) => a.id)),
      runs.listRecent(ws, EVAL_RECENT_RUNS),
    ]);
    return {
      agents: list.map((a) => {
        const own = doneChrono.filter((r) => r.agent_id === a.id);
        const headline = pickHeadline(own.map(forHistory));
        const headlineRecord = headline ? own.find((r) => r.id === headline.id) : undefined;
        return {
          agent_id: a.id,
          agent_name: a.name,
          provider: a.provider,
          model: a.model,
          headline: headline?.metrics ?? null,
          headline_version: headlineRecord?.agent_version ?? null,
          headline_ran_at: headlineRecord?.ran_at ?? null,
          recall_trend: own.map((r) => r.metrics.recall),
        };
      }),
      recent_runs: recent,
      alert: null,
    };
  }

  /**
   * @param ws Workspace id.
   * @param oldId Id of the older run.
   * @param newId Id of the newer run.
   * @returns Metrics over the cases scored in both runs, dataset and config differences, flips.
   * @throws NotFoundError when either run is not in the workspace.
   */
  async compare(ws: string, oldId: string, newId: string): Promise<EvalCompare> {
    const sides = await this.deps.runs.forCompare(ws, oldId, newId);
    if (!sides) throw new NotFoundError('Eval run not found');
    return {
      old: { ...sides.old.record, config_snapshot: sides.old.input.config_snapshot },
      new: { ...sides.new.record, config_snapshot: sides.new.input.config_snapshot },
      ...compareRuns(sides.old.input, sides.new.input),
    };
  }

  /**
   * Boot reaper: runs left `running` by a dead process become `interrupted` (AC-79).
   *
   * @returns The number of runs reaped.
   */
  reapInterrupted(): Promise<number> {
    return this.deps.runs.markRunningInterrupted(this.deps.now());
  }
}
