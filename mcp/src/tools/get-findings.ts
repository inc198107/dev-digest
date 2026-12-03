import { z } from 'zod';
import { attempt } from '../application/api-errors.js';
import type { ReviewView, RunView } from '../application/ports.js';
import { resolvePull } from '../application/resolvers.js';
import { defineTool, type ToolArgs, type ToolContext } from '../application/tool.js';
import {
  DEFAULT_FINDINGS_LIMIT,
  MAX_FINDINGS_LIMIT,
  buildFindingsPayload,
  type FindingsPayload,
} from '../domain/findings-payload.js';
import * as messages from '../domain/messages.js';
import { ok, type ToolOutcome } from '../domain/outcome.js';
import { parseRepoRef } from '../domain/repo-ref.js';
import { SEVERITIES, type Severity } from '../domain/severity.js';

/** Description shown to the model (D6: key words first, short). */
const DESCRIPTION =
  "Get findings of a finished DevDigest review. Address by run_id, or by repo+pr (+agent) for the latest review. Concise by default; response_format='detailed' adds rationale and suggestion. Filters: min_severity, limit, offset.";

/** A correct call of each addressing mode, quoted in `invalid_arguments` errors. */
const CALL_EXAMPLE =
  'get_findings(repo="acme/payments-api", pr=482) or get_findings(run_id="<uuid returned by run_agent_on_pr>")';

/** Largest PR number accepted (same cap as `run_agent_on_pr`). */
const MAX_PR_NUMBER = 10_000_000;

/** Largest paging offset accepted. */
const MAX_OFFSET = 10_000;

/** Flat input shape (R9); bounds are explicit so the JSON Schema carries them. */
const inputShape = {
  run_id: z.uuid().optional(),
  repo: z.string().max(200).optional(),
  pr: z.number().int().min(1).max(MAX_PR_NUMBER).optional(),
  agent: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(MAX_FINDINGS_LIMIT).optional(),
  offset: z.number().int().min(0).max(MAX_OFFSET).optional(),
  min_severity: z.enum(SEVERITIES).optional(),
  response_format: z.enum(['concise', 'detailed']).optional(),
};

type Args = ToolArgs<typeof inputShape>;

/** How a call addresses the review. */
type Addressing =
  | { readonly mode: 'run'; readonly runId: string }
  | { readonly mode: 'pull'; readonly repo: string; readonly pr: number; readonly agent: string | undefined };

/**
 * Checks that exactly one addressing mode is used (A27) and that the paging values are in range.
 * @param args Parsed arguments.
 * @returns the addressing, or an `invalid_arguments` outcome
 */
function validate(args: Args): { addressing: Addressing } | { error: ToolOutcome } {
  const invalid = (problem: string): { error: ToolOutcome } => ({
    error: messages.invalidArguments(problem, CALL_EXAMPLE),
  });
  const { run_id: runId, repo, pr, agent, limit, offset } = args;

  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > MAX_FINDINGS_LIMIT)) {
    return invalid(`limit must be an integer from 1 to ${MAX_FINDINGS_LIMIT}`);
  }
  if (offset !== undefined && (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET)) {
    return invalid(`offset must be an integer from 0 to ${MAX_OFFSET}`);
  }

  if (runId !== undefined) {
    if (repo !== undefined || pr !== undefined || agent !== undefined) {
      return invalid('pass either run_id, or repo+pr (+agent), not both');
    }
    return { addressing: { mode: 'run', runId } };
  }
  if (repo === undefined && pr === undefined) {
    return invalid(
      agent === undefined
        ? 'pass run_id, or repo and pr'
        : 'agent can only be used together with repo and pr; pass repo+pr (+agent), or run_id',
    );
  }
  if (repo === undefined || pr === undefined) {
    return invalid('repo and pr must be given together');
  }
  if (!Number.isInteger(pr) || pr < 1 || pr > MAX_PR_NUMBER) {
    return invalid(`pr must be an integer from 1 to ${MAX_PR_NUMBER}`);
  }
  return { addressing: { mode: 'pull', repo, pr, agent } };
}

/**
 * Picks the latest finished review, optionally of one agent. Same rule as the server's Smart
 * Diff `latest-reviews.ts` (newest `kind: 'review'` by `created_at`, agent matched by name
 * ignoring case), reimplemented here because mcp/ never imports server code. The API does not
 * order `GET /pulls/:id/reviews`, so the order is established here.
 * @param reviews All reviews of the PR.
 * @param agent Agent name filter, if any.
 * @returns the newest matching review, or undefined
 */
export function latestReview(reviews: readonly ReviewView[], agent?: string): ReviewView | undefined {
  const wanted = agent?.trim().toLowerCase();
  const candidates = reviews.filter(
    (r) => r.kind === 'review' && (wanted === undefined || (r.agent_name ?? '').trim().toLowerCase() === wanted),
  );
  let best: ReviewView | undefined;
  for (const r of candidates) {
    if (best === undefined || timeOf(r.created_at) > timeOf(best.created_at)) best = r;
  }
  return best;
}

/**
 * @param iso ISO timestamp.
 * @returns milliseconds, or 0 when unparsable
 */
function timeOf(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Builds the ok outcome of a finished review.
 * @param payload The compact payload.
 * @param addressing Original addressing, for the follow-up hint.
 * @returns the outcome
 */
function donePayload(payload: FindingsPayload, addressing: Addressing): ToolOutcome {
  const c = payload.counts_by_severity;
  const open = c.CRITICAL + c.WARNING + c.SUGGESTION;
  const headline = `Finished review: ${open} open findings (${c.CRITICAL} critical, ${c.WARNING} warning, ${c.SUGGESTION} suggestion); showing ${payload.findings.length}.`;
  if (payload.next_offset === null) return ok(headline, { ...payload });
  const where =
    addressing.mode === 'run' || payload.run_id !== null
      ? `run_id="${payload.run_id ?? (addressing.mode === 'run' ? addressing.runId : '')}"`
      : `repo="${addressing.repo}", pr=${addressing.pr}`;
  return ok(headline, { ...payload }, `call get_findings with ${where}, offset=${payload.next_offset} for more`);
}

/**
 * Handles `run_id` addressing.
 * @param runId Run id.
 * @param args Parsed arguments.
 * @param ctx Collaborators.
 * @returns the outcome
 */
async function byRun(runId: string, args: Args, ctx: ToolContext): Promise<ToolOutcome> {
  const fetched = await attempt<RunView>(() => ctx.api.getRun(runId, { signal: ctx.signal }), {
    apiUrl: ctx.config.apiUrl,
    webUrl: ctx.config.webUrl,
    runId,
  });
  if (!fetched.ok) return fetched.outcome;
  const run = fetched.value;
  if (run.status === 'running') return messages.runStillRunning(run.run_id);
  if (run.status === 'failed') return messages.runFailed(run.run_id, run.error);
  if (run.status === 'cancelled') return messages.runCancelled(run.run_id);
  if (run.review === null) return messages.badResponse('GET /runs/:id');

  const payload = buildFindingsPayload(
    { ...run.review, agent_name: run.review.agent_name ?? run.agent_name },
    {
      repo: run.repo_full_name ?? 'unknown',
      pr: run.pr_number ?? 0,
      format: args.response_format ?? 'concise',
      limit: args.limit ?? DEFAULT_FINDINGS_LIMIT,
      offset: args.offset ?? 0,
      ...(args.min_severity === undefined ? {} : { minSeverity: args.min_severity as Severity }),
    },
  );
  return donePayload(payload, { mode: 'run', runId });
}

/**
 * Handles `repo`+`pr` addressing (no sync: this tool has no side effects).
 * @param addressing Repo, PR and optional agent.
 * @param args Parsed arguments.
 * @param ctx Collaborators.
 * @returns the outcome
 */
async function byPull(
  addressing: Extract<Addressing, { mode: 'pull' }>,
  args: Args,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const deps = { api: ctx.api, apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl };
  const ref = parseRepoRef(addressing.repo);
  const repoName = ref?.fullName ?? addressing.repo;
  const errCtx = { apiUrl: deps.apiUrl, webUrl: deps.webUrl, repo: repoName, pr: addressing.pr };

  const pull = await resolvePull(deps, addressing.repo, addressing.pr, { signal: ctx.signal });
  if (!pull.ok) return pull.outcome;
  const reviews = await attempt(() => ctx.api.reviewsForPull(pull.value.pr_id, { signal: ctx.signal }), errCtx);
  if (!reviews.ok) return reviews.outcome;
  const active = await attempt(() => ctx.api.activeRuns(pull.value.pr_id, { signal: ctx.signal }), errCtx);
  if (!active.ok) return active.outcome;

  const wanted = addressing.agent?.trim().toLowerCase();
  const running = active.value.find((r) => wanted === undefined || (r.agent_name ?? '').trim().toLowerCase() === wanted);
  const latest = latestReview(reviews.value, addressing.agent);

  if (latest === undefined) {
    if (running) return messages.runStillRunning(running.run_id);
    const reviewedBy = [
      ...new Set(
        reviews.value
          .filter((r) => r.kind === 'review' && r.agent_name)
          .map((r) => r.agent_name as string),
      ),
    ].sort((a, b) => a.localeCompare(b));
    return messages.noReview(repoName, addressing.pr, addressing.agent, reviewedBy);
  }

  const payload = buildFindingsPayload(latest, {
    repo: pull.value.repo_full_name,
    pr: pull.value.number,
    format: args.response_format ?? 'concise',
    limit: args.limit ?? DEFAULT_FINDINGS_LIMIT,
    offset: args.offset ?? 0,
    ...(args.min_severity === undefined ? {} : { minSeverity: args.min_severity as Severity }),
    ...(running ? { newerRunId: running.run_id } : {}),
  });
  return donePayload(payload, addressing);
}

/** The `get_findings` tool (R12): findings of a finished review, by run id or by repo+PR. */
export const getFindingsTool = defineTool({
  name: 'get_findings',
  description: DESCRIPTION,
  inputShape,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const checked = validate(args);
    if ('error' in checked) return checked.error;
    const { addressing } = checked;
    return addressing.mode === 'run' ? byRun(addressing.runId, args, ctx) : byPull(addressing, args, ctx);
  },
});
