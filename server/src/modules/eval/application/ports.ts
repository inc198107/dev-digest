import type {
  EvalCase,
  EvalCasePrMeta,
  EvalCaseResult,
  EvalCaseSummary,
  EvalCaseStatus,
  EvalCaseType,
  EvalConfigSnapshot,
  EvalExpectation,
  EvalPair,
  EvalRun,
  EvalRunDetail,
  EvalRunRecord,
  EvalRunStatus,
  Finding,
  LLMProvider,
  Provider,
  UnifiedDiff,
} from '@devdigest/shared';
import type { PatchFile } from '../domain/diff.js';
import type {
  AgentForSnapshot,
  CompareRunInput,
  FrozenCase,
  PositionedResult,
  SkillForSnapshot,
  SourceFinding,
} from '../domain/types.js';

export type {
  AgentForSnapshot,
  CompareRunInput,
  FrozenCase,
  PositionedResult,
  ResultForMetrics,
  SkillForSnapshot,
  SourceFinding,
} from '../domain/types.js';

/** Fields of a case row to insert. */
export interface NewEvalCase {
  workspaceId: string;
  agentId: string;
  type: EvalCaseType;
  status: EvalCaseStatus;
  name: string;
  notes: string | null;
  inputDiff: string;
  inputFiles: string[];
  inputMeta: EvalCasePrMeta;
  expectedOutput: EvalExpectation[];
  sourceFindingId: string | null;
  now: Date;
}

/** Outcome of `EvalCaseStore.insert`: the stored case, or the id of the case that already exists. */
export type InsertCaseResult = { case: EvalCase } | { conflict: string };

/** Fields of a case an edit may change (SPEC-05 AC-37..AC-44). */
export interface EvalCasePatch {
  name: string;
  notes: string | null;
  expected_output: EvalExpectation[];
  updatedAt: Date;
}

/** A case as the run start validates the requested ids. */
export interface EvalCaseRef {
  id: string;
  agent_id: string;
  status: EvalCaseStatus;
}

/** A runnable case before its fingerprint is computed (plan D13). */
export type FrozenCaseSource = Omit<FrozenCase, 'input_fingerprint'>;

/** Persistence of eval cases. Every method is scoped by workspace. */
export interface EvalCaseStore {
  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Summaries, `created_at DESC, id DESC`, each with its last result (AC-23, AC-26).
   */
  listByAgent(ws: string, agentId: string): Promise<EvalCaseSummary[]>;
  get(ws: string, id: string): Promise<EvalCase | undefined>;
  findIdBySourceFinding(ws: string, findingId: string): Promise<string | undefined>;
  /** Insert a case; a duplicate `source_finding_id` yields `{ conflict: existingId }` (AC-14). */
  insert(row: NewEvalCase): Promise<InsertCaseResult>;
  update(ws: string, id: string, patch: EvalCasePatch): Promise<EvalCase | undefined>;
  /** Turn a draft into an active case; `undefined` when the case does not exist. */
  confirm(ws: string, id: string, now: Date): Promise<EvalCase | undefined>;
  delete(ws: string, id: string): Promise<boolean>;
  /** Active cases of an agent, `created_at ASC, id ASC` (AC-62). */
  activeForRun(ws: string, agentId: string): Promise<FrozenCaseSource[]>;
  getMany(ws: string, ids: string[]): Promise<EvalCaseRef[]>;
  /** Current expectations by case id; deleted cases are absent. */
  liveExpectations(ws: string, caseIds: string[]): Promise<Map<string, EvalExpectation[]>>;
  /** Case id by source finding id. */
  linksByFindingIds(ws: string, findingIds: string[]): Promise<Map<string, string>>;
}

/** Fields of a run row to insert in the `running` state. */
export interface NewEvalRun {
  workspaceId: string;
  agentId: string;
  casesTotal: number;
  configSnapshot: EvalConfigSnapshot;
  configHash: string;
  datasetFingerprint: string;
  includedCases: FrozenCase[];
  ranAt: Date;
}

/** Outcome of `EvalRunStore.insertRunning`. */
export type InsertRunResult = { run: EvalRunRecord } | { conflict: true };

/** What the executor needs to run a stored run. */
export interface RunForExecution {
  workspaceId: string;
  agentId: string;
  snapshot: EvalConfigSnapshot;
  included: FrozenCase[];
}

/** A stored case result before `case_changed` (computed by the use case, D25). */
export type StoredCaseResult = Omit<EvalCaseResult, 'case_changed'>;

/** A run with its snapshot and stored results. */
export type StoredRunDetail = Omit<EvalRunDetail, 'results'> & { results: StoredCaseResult[] };

/** One side of a compare. */
export interface CompareSource {
  record: EvalRunRecord;
  input: CompareRunInput;
}

/** Persistence of eval runs. Reads are scoped by workspace; executor methods take a run id. */
export interface EvalRunStore {
  hasRunning(ws: string, agentId: string): Promise<boolean>;
  /** Insert a `running` run; the one-running-per-agent index yields `{ conflict: true }`. */
  insertRunning(row: NewEvalRun): Promise<InsertRunResult>;
  /** Status of a run, or `undefined` when its row is gone (agent deleted). */
  statusOf(runId: string): Promise<EvalRunStatus | undefined>;
  forExecution(runId: string): Promise<RunForExecution | undefined>;
  getRecord(ws: string, id: string): Promise<EvalRunRecord | undefined>;
  getDetail(ws: string, id: string): Promise<StoredRunDetail | undefined>;
  /** Runs of an agent, `ran_at DESC, id DESC`, without heavy columns (AC-109). */
  listByAgent(ws: string, agentId: string): Promise<EvalRunRecord[]>;
  /** Most recent runs of the workspace, with `agent_name`. */
  listRecent(ws: string, limit: number): Promise<EvalRunRecord[]>;
  /** Done runs of the given agents, oldest first. */
  listDoneChrono(ws: string, agentIds: string[]): Promise<EvalRunRecord[]>;
  /** Both runs of a compare, or `undefined` when either is missing. */
  forCompare(
    ws: string,
    oldId: string,
    newId: string,
  ): Promise<{ old: CompareSource; new: CompareSource } | undefined>;
  /** Cancel a running run (D3); false when it was not running. */
  cancelIfRunning(ws: string, id: string, now: Date): Promise<boolean>;
  /** Set a terminal status on a still running run; false when it was not running. */
  finalizeIfRunning(runId: string, status: EvalRunStatus, now: Date): Promise<boolean>;
  /** Boot reaper: `running` becomes `interrupted` (AC-79). */
  markRunningInterrupted(now: Date): Promise<number>;
}

/** A result of one case, as the executor writes it. */
export type NewEvalResult = Omit<EvalCaseResult, 'id' | 'case_changed'> & {
  input_fingerprint: string;
  findings: Finding[];
};

/** The operations that run inside one transaction (D3, plan "concurrent aggregate writes"). */
export interface EvalRunTx {
  /** `SELECT … FOR UPDATE` on the run; its status, or `undefined` when missing. */
  lockRun(runId: string): Promise<EvalRunStatus | undefined>;
  /** Insert a result only while the run is `running`; false otherwise (D3). */
  insertResultIfRunning(runId: string, result: NewEvalResult): Promise<boolean>;
  listResultsForMetrics(runId: string): Promise<PositionedResult[]>;
  writeAggregates(runId: string, metrics: EvalRun, casesDone: number): Promise<void>;
  /** Pairs of one result of the run, or `undefined` when it does not exist. */
  getPairs(runId: string, resultId: string): Promise<EvalPair[] | undefined>;
  setPairs(resultId: string, pairs: EvalPair[]): Promise<void>;
}

/** Unit of work over the eval tables: the use case owns the transaction. */
export interface EvalUnitOfWork {
  run<T>(work: (tx: EvalRunTx) => Promise<T>): Promise<T>;
}

/** A finding with the context a case is built from, read from the reviews module. */
export interface FindingForCase {
  id: string;
  /** Agent that produced the finding; null when the review has none. */
  agent_id: string | null;
  /** The user's decision on the finding; null while unresolved. */
  decision: 'accepted' | 'dismissed' | null;
  finding: SourceFinding;
  pr: EvalCasePrMeta;
  /** Patch of every changed file of the pull request. */
  files: PatchFile[];
}

/** Read port over findings (implemented by the container). */
export interface EvalFindingSource {
  get(ws: string, findingId: string): Promise<FindingForCase | undefined>;
}

/** An agent as the eval module reads it. */
export interface EvalAgentInfo extends AgentForSnapshot {
  id: string;
  name: string;
}

/** Read port over agents (implemented by the container). */
export interface EvalAgentDirectory {
  get(ws: string, id: string): Promise<EvalAgentInfo | undefined>;
  list(ws: string): Promise<Pick<EvalAgentInfo, 'id' | 'name' | 'provider' | 'model'>[]>;
}

/** Read port over the skills linked to an agent (implemented by the container). */
export interface EvalSkillSource {
  forAgent(ws: string, agentId: string): Promise<SkillForSnapshot[]>;
}

/** Builds the LLM provider of an agent (implemented by the container). */
export type EvalLlmFactory = (provider: Provider) => Promise<LLMProvider>;

/** Parses diff text (implemented by the container). */
export type EvalDiffParser = (text: string) => UnifiedDiff;

/** In-memory cancel flags of the runs executing in this process (plan D3, AC-75). */
export interface EvalCancelRegistry {
  request(runId: string): void;
  isRequested(runId: string): boolean;
  clear(runId: string): void;
}

/** Executes a stored run; the use case hands it to `background`. */
export interface EvalRunExecution {
  execute(runId: string): Promise<void>;
}

/** Current time, injected. */
export type Clock = () => Date;

/** Runs a task detached from the request (implemented by the container). */
export type Background = (task: () => Promise<void>) => void;
