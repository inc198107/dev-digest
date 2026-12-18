import { z } from 'zod';
import { SkillType } from './knowledge.js';

/**
 * Run trace. The ENTIRE trace of one run is persisted as a SINGLE
 * jsonb document in `run_traces` (not per-row). Live events stream via SSE
 * during the run; the full log is written once on completion.
 */

export const RunEventKind = z.enum(['info', 'tool', 'result', 'error']);
export type RunEventKind = z.infer<typeof RunEventKind>;

/** A single live-log line. `t` = elapsed timestamp string (e.g. "00.31"). */
export const RunLogLine = z.object({
  t: z.string(),
  kind: RunEventKind,
  msg: z.string(),
});
export type RunLogLine = z.infer<typeof RunLogLine>;

/** SSE payload streamed on `/runs/:id/events`. */
export const RunEvent = z.object({
  runId: z.string(),
  seq: z.number().int(),
  kind: RunEventKind,
  msg: z.string(),
  t: z.string(),
  data: z.unknown().optional(),
});
export type RunEvent = z.infer<typeof RunEvent>;

export const ToolCall = z.object({
  tool: z.string(),
  args: z.string(),
  meta: z.string().nullish(),
  ms: z.number().int(),
});
export type ToolCall = z.infer<typeof ToolCall>;

/**
 * One skill as it entered a run's prompt: the formatted block (name, description, body) and
 * the tokens it added. Listed in link order.
 */
export const SkillBlock = z.object({
  id: z.string(),
  name: z.string(),
  type: SkillType,
  version: z.number().int(),
  tokens: z.number().int(),
  text: z.string(),
});
export type SkillBlock = z.infer<typeof SkillBlock>;

/** One section of an assembled prompt: size only, never the content. */
export const PromptSection = z.object({
  name: z.string(),
  source: z.string(),
  chars: z.number().int(),
  tokens_est: z.number().int(),
});
export type PromptSection = z.infer<typeof PromptSection>;

export const PromptAssembly = z.object({
  system: z.string(),
  /** All skill blocks joined, as sent under `## Skills / rules`; null when none. */
  skills: z.string().nullish(),
  /** Each enabled linked skill with its token count; nullish: older traces lack it. */
  skill_blocks: z.array(SkillBlock).nullish(),
  memory: z.string().nullish(),
  specs: z.string().nullish(),
  /** Callers-of-changed-symbols digest (T1.3); null when absent. */
  callers: z.string().nullish(),
  /** Repo skeleton / map (T3); null when absent. Enables per-slot token
      attribution in the run trace. */
  repo_map: z.string().nullish(),
  /** PR author's description/body (truncated); null when absent. */
  pr_description: z.string().nullish(),
  /** PR intent block (scope rule + wrapped intent) as sent; null when absent. */
  intent: z.string().nullish(),
  /** Per-section composition (name, source, size); nullish: older traces lack it. */
  sections: z.array(PromptSection).nullish(),
  user: z.string(),
});
export type PromptAssembly = z.infer<typeof PromptAssembly>;

export const MemoryPulled = z.object({
  pr: z.number().int().nullish(),
  text: z.string(),
});
export type MemoryPulled = z.infer<typeof MemoryPulled>;

export const RunStats = z.object({
  duration_ms: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  /** USD cost of the run. Nullish: traces persisted before cost tracking lack it. */
  cost_usd: z.number().nullish(),
  findings: z.number().int(),
  grounding: z.string(),
});
export type RunStats = z.infer<typeof RunStats>;

/** Why a selected project-context document was not injected into a run. */
export const SpecSkipReason = z.enum(['missing', 'too_large', 'unreadable', 'not_allowed', 'no_clone']);
export type SpecSkipReason = z.infer<typeof SpecSkipReason>;

/** A project-context document that was selected for a run but skipped. */
export const SpecSkipped = z.object({
  path: z.string(),
  reason: SpecSkipReason,
});
export type SpecSkipped = z.infer<typeof SpecSkipped>;

/** The single-document trace stored in `run_traces.trace`. */
export const RunTrace = z.object({
  config: z.object({
    agent: z.string(),
    version: z.string().nullish(),
    provider: z.string().nullish(),
    model: z.string(),
    pr: z.number().int().nullish(),
    source: z.enum(['local', 'ci']).default('local'),
    /** Commit the run reviewed. */
    commit_sha: z.string().nullish(),
    /** What the run was built with (CI runs). */
    dependencies: z
      .object({
        runner_version: z.string(),
        runner_digest: z.string().nullable(),
        skills: z.array(z.object({ slug: z.string(), version: z.number().int() })),
      })
      .nullish(),
    /** Where a CI run happened. */
    ci: z
      .object({
        repo: z.string(),
        pr_number: z.number().int(),
        github_run_id: z.number().int(),
        run_attempt: z.number().int(),
        job_url: z.string(),
        workflow_version: z.number().int().nullable(),
      })
      .nullish(),
  }),
  stats: RunStats,
  prompt_assembly: PromptAssembly,
  tool_calls: z.array(ToolCall),
  raw_output: z.string(),
  memory_pulled: z.array(MemoryPulled),
  specs_read: z.array(z.string()),
  /** Optional: traces persisted before project context lack it. */
  specs_skipped: z.array(SpecSkipped).optional(),
  log: z.array(RunLogLine),
});
export type RunTrace = z.infer<typeof RunTrace>;

/**
 * One row of a PR's run history (every agent_runs row, any status). Surfaced on
 * the PR page so runs — including FAILED ones with their error — survive reload.
 */
export const RunSummary = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.string().nullable(), // running | done | failed | cancelled
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  findings_count: z.number().int().nullable(),
  grounding: z.string().nullable(),
  ran_at: z.string().nullable(),
  // Review outcome, denormalized onto the run row at completion (the timeline
  // has no FK to the review). score = the review's 0-100 score; blockers =
  // findings that trip the agent's gate. Null on failed/cancelled runs.
  score: z.number().int().nullable(),
  blockers: z.number().int().nullable(),
  /** USD cost of the run; null when unknown, on failed/cancelled and legacy runs. */
  cost_usd: z.number().nullable(),
  /** Id of the multi-agent run this run belongs to; null/absent otherwise. */
  multi_agent_run_id: z.string().nullish(),
});
export type RunSummary = z.infer<typeof RunSummary>;
