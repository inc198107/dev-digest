import { z } from 'zod';
import type { Agent, BlastRadius, PrBriefState,ConventionList, FindingRecord, PullLookupResult, Repo, ReviewRecord, RunDetail } from '@devdigest/shared';
import type {
  ActiveRunView,
  AgentView,
  BlastRadiusView,
  ConventionListView,
  FindingView,
  PrBriefStateView,
  PullLookupView,
  RepoView,
  ReviewView,
  RunView,
  StartedRunView,
} from '../application/ports.js';

/**
 * Narrow zod 4 schemas of the API responses, one per port view. Each schema is annotated with
 * its port view type, so a drift between schema and port fails the typecheck; the type-level
 * assertions at the bottom check the other direction against the shared contracts
 * (`import type` only: the shared files are zod 3 and are never executed here).
 * Unknown keys are stripped; a missing or mistyped required field fails parsing, which the
 * adapter reports as `bad_response`.
 */

const Severity = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);

export const AgentViewSchema: z.ZodType<AgentView> = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  model: z.string(),
  enabled: z.boolean(),
});

export const RepoViewSchema: z.ZodType<RepoView> = z.object({
  id: z.string(),
  full_name: z.string(),
});

export const PullLookupViewSchema: z.ZodType<PullLookupView> = z.object({
  repo_id: z.string(),
  repo_full_name: z.string(),
  pr_id: z.string(),
  number: z.number(),
  title: z.string(),
  status: z.string(),
  head_sha: z.string(),
  updated_at: z.string().nullable(),
});

export const FindingViewSchema: z.ZodType<FindingView> = z.object({
  id: z.string(),
  severity: Severity,
  category: z.string(),
  title: z.string(),
  file: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  rationale: z.string(),
  suggestion: z.string().nullish(),
  confidence: z.number(),
  dismissed_at: z.string().nullable(),
});

export const ReviewViewSchema: z.ZodType<ReviewView> = z.object({
  id: z.string(),
  pr_id: z.string(),
  agent_name: z.string().nullish(),
  run_id: z.string().nullable(),
  kind: z.enum(['summary', 'review']),
  verdict: z.string().nullable(),
  summary: z.string().nullable(),
  score: z.number().nullable(),
  created_at: z.string(),
  findings: z.array(FindingViewSchema),
});

export const RunViewSchema: z.ZodType<RunView> = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.enum(['running', 'done', 'failed', 'cancelled']),
  error: z.string().nullable(),
  pr_id: z.string().nullable(),
  repo_full_name: z.string().nullable(),
  pr_number: z.number().nullable(),
  review: ReviewViewSchema.nullable(),
});

export const ActiveRunViewSchema: z.ZodType<ActiveRunView> = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
});

/** `POST /pulls/:id/review` response: only the created runs are read. */
export const StartReviewResponseSchema = z.object({
  runs: z.array(
    z.object({
      run_id: z.string(),
      agent_id: z.string(),
      agent_name: z.string(),
    }) satisfies z.ZodType<StartedRunView>,
  ),
});

export const ConventionListViewSchema: z.ZodType<ConventionListView> = z.object({
  candidates: z.array(
    z.object({
      id: z.string(),
      rule: z.string(),
      evidence_path: z.string(),
      confidence: z.number(),
      accepted: z.boolean(),
    }),
  ),
  last_scan_at: z.string().nullable(),
});

export const BlastRadiusViewSchema: z.ZodType<BlastRadiusView> = z.object({
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(
    z.object({
      symbol: z.string(),
      file: z.string(),
      callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number() })),
      total_callers: z.number(),
      endpoints_affected: z.array(z.string()),
      crons_affected: z.array(z.string()),
    }),
  ),
  summary: z.string(),
  totals: z.object({
    symbols: z.number(),
    callers: z.number(),
    endpoints: z.number(),
    crons: z.number(),
  }),
  degraded: z.boolean(),
  reason: z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']).nullable(),
  indexed_sha: z.string().nullable(),
  limits: z.object({ max_callers_per_symbol: z.number(), bfs_depth: z.number() }),
});

export const PrBriefStateViewSchema: z.ZodType<PrBriefStateView> = z.object({
  brief: z
    .object({
      pr_id: z.string(),
      head_sha: z.string(),
      stale: z.boolean(),
      generated_at: z.string(),
      model: z.string(),
      tokens_in: z.number(),
      tokens_out: z.number(),
      cost_usd: z.number().nullable(),
      missing: z.array(z.string()),
      dropped: z.object({ risks: z.number(), review_focus: z.number() }),
      brief: z.object({
        summary: z.string(),
        intent: z
          .object({ intent: z.string(), in_scope: z.array(z.string()), out_of_scope: z.array(z.string()) })
          .nullable(),
        blast: z
          .object({
            summary: z.string(),
            degraded: z.boolean(),
            reason: z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']).nullable(),
          })
          .nullable(),
        risks: z.object({
          risks: z.array(
            z.object({
              kind: z.string(),
              title: z.string(),
              explanation: z.string(),
              severity: z.enum(['high', 'medium', 'low']),
              file_refs: z.array(z.string()),
            }),
          ),
        }),
        review_focus: z.array(z.object({ file: z.string(), line: z.number(), reason: z.string() })),
        history: z.object({
          history: z.array(
            z.object({
              pr_number: z.number(),
              title: z.string(),
              merged_at: z.string(),
              author: z.string(),
              files_overlap: z.array(z.string()),
              notes: z.string(),
            }),
          ),
        }),
      }),
    })
    .nullable(),
  generating: z.boolean(),
});

/** Error envelope`{ error: { code, message, details? } }`; every field tolerated as missing. */
export const ErrorEnvelopeSchema = z.object({
  error: z
    .object({
      code: z.string().optional(),
      message: z.string().optional(),
      details: z.unknown().optional(),
    })
    .optional(),
});

/** `details` of a lookup 404. */
export const LookupDetailsSchema = z.object({
  reason: z.enum(['repo_not_connected', 'pr_not_synced']).optional(),
  repo_id: z.string().optional(),
});

type Assert<T extends true> = T;
type Fits<Shared, View> = [Shared] extends [View] ? true : false;

/** Compile-time parity: the shared (server) contract types are assignable to the port views. */
export type SharedParityChecks = [
  Assert<Fits<Agent, AgentView>>,
  Assert<Fits<Repo, RepoView>>,
  Assert<Fits<PullLookupResult, PullLookupView>>,
  Assert<Fits<FindingRecord, FindingView>>,
  Assert<Fits<ReviewRecord, ReviewView>>,
  Assert<Fits<RunDetail, RunView>>,
  Assert<Fits<ConventionList, ConventionListView>>,
  Assert<Fits<BlastRadius, BlastRadiusView>>,
  Assert<Fits<PrBriefState, PrBriefStateView>>,
];
