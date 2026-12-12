import type {
  EvalCasePrMeta,
  EvalCaseResultStatus,
  EvalCaseType,
  EvalConfigSnapshot,
  EvalExpectation,
  EvalPair,
  EvalRun,
  EvalRunStatus,
  Finding,
  FindingCategory,
  Provider,
  ReviewStrategy,
  Severity,
} from '@devdigest/shared';

/** The finding fields a case is seeded from (SPEC-05 AC-9, AC-10). */
export interface SourceFinding {
  file: string;
  start_line: number;
  end_line: number;
  category: FindingCategory;
  severity: Severity;
  title: string;
  rationale: string;
  suggestion?: string | null;
}

/** A case copied into the run at its start (plan D13). */
export interface FrozenCase {
  case_id: string;
  name: string;
  type: EvalCaseType;
  expectations: EvalExpectation[];
  input_diff: string;
  input_meta: EvalCasePrMeta;
  input_fingerprint: string;
}

/** The mechanical scoring of one case (SPEC-05 AC-83..AC-88). */
export interface ScoredCase {
  pairs: EvalPair[];
  status: Exclude<EvalCaseResultStatus, 'error'>;
  unlabelled_count: number;
  near_miss_count: number;
}

/** What the run aggregation needs from one stored case result. */
export interface ResultForMetrics {
  status: EvalCaseResultStatus;
  case_type: EvalCaseType;
  expectations: EvalExpectation[];
  pairs: EvalPair[];
  returned_count: number;
  dropped_count: number;
  duration_ms: number | null;
  cost_usd: number | null;
}

/** A finished or running run as the history functions read it. */
export interface RunForHistory {
  id: string;
  status: EvalRunStatus;
  ran_at: string;
  agent_version: number;
  dataset_fingerprint: string;
  metrics: EvalRun;
}

/** A stored result positioned in its run (position indexes `included_cases`). */
export interface PositionedResult extends ResultForMetrics {
  position: number;
}

/** One side of a compare. */
export interface CompareRunInput {
  included_cases: FrozenCase[];
  results: PositionedResult[];
  config_snapshot: EvalConfigSnapshot;
  config_hash: string;
  dataset_fingerprint: string;
}

/** The agent fields the configuration snapshot reads (plan D26). */
export interface AgentForSnapshot {
  version: number;
  provider: Provider;
  model: string;
  strategy?: ReviewStrategy | null;
  system_prompt: string;
}

/** A linked enabled skill as the snapshot reads it. */
export interface SkillForSnapshot {
  name: string;
  version: number;
  text: string;
}

/** Re-export so domain modules share one finding type. */
export type { Finding };
