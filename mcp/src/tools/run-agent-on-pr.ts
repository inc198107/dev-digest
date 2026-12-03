import { z } from 'zod';
import { defineTool, type ToolContext } from '../application/tool.js';
import { attempt, failureToOutcome, type ErrorContext } from '../application/api-errors.js';
import { resolveAgentByName, resolvePull, type ResolverDeps } from '../application/resolvers.js';
import { waitForRun } from '../application/run-waiter.js';
import { buildFindingsPayload, DEFAULT_FINDINGS_LIMIT } from '../domain/findings-payload.js';
import * as messages from '../domain/messages.js';
import { type ToolOutcome, fail, ok } from '../domain/outcome.js';
import type { ApiFailure, RunView } from '../application/ports.js';

/** Largest PR number accepted (far above any real PR, keeps the schema bounded). */
const MAX_PR_NUMBER = 10_000_000;

/**
 * Words the "run finished" outcome: the compact findings payload plus whether this call
 * attached to an already running run.
 * @param run The finished run.
 * @param repo `owner/name`.
 * @param pr PR number.
 * @param attached True when no new run was started.
 * @returns the outcome
 */
function doneOutcome(run: RunView, repo: string, pr: number, attached: boolean): ToolOutcome {
  if (run.review === null) return messages.noReview(repo, pr, run.agent_name ?? undefined);
  const payload = buildFindingsPayload(run.review, {
    repo,
    pr,
    format: 'concise',
    limit: DEFAULT_FINDINGS_LIMIT,
    offset: 0,
  });
  const total = payload.counts_by_severity.CRITICAL + payload.counts_by_severity.WARNING + payload.counts_by_severity.SUGGESTION;
  const headline = `Review finished (${attached ? 'attached to a run already in progress' : 'new run'}): ${total} open findings, verdict ${payload.verdict ?? 'none'}.`;
  const next = payload.has_more
    ? `call get_findings with run_id="${run.run_id}" and offset=${payload.next_offset} for more`
    : undefined;
  return ok(headline, { ...payload, run_id: run.run_id, attached }, next);
}

/**
 * Turns a run that ended badly into an error that says how to recover.
 * @param run The failed or cancelled run.
 * @param webUrl Web UI base URL.
 * @returns the error outcome
 */
function badRunOutcome(run: RunView, webUrl: string): ToolOutcome {
  if (run.status === 'cancelled') return messages.runCancelled(run.run_id);
  const base = messages.runFailed(run.run_id, run.error);
  return {
    ...base,
    next: `If the reason mentions a missing key, set OPENROUTER_API_KEY in ${webUrl}/settings; then call run_agent_on_pr again.`,
  };
}

/**
 * Error for a wait that lost contact with the API; the run id is kept so the result is still
 * reachable once the API is back.
 * @param failure The last failure.
 * @param runId Run being waited for.
 * @param ctx Wording context.
 * @returns the error outcome
 */
function lostContactOutcome(failure: ApiFailure, runId: string, ctx: ErrorContext): ToolOutcome {
  const base = failureToOutcome(failure, ctx);
  return {
    ...base,
    message: `Lost contact with the API while waiting for review run ${runId}: ${base.message}`,
    next: `Restart the API if it is down (./scripts/dev.sh), then call get_findings with run_id="${runId}".`,
  };
}

/**
 * Handler: agent, then PR (with sync), then PR details, then dedup, then start, then wait.
 * @param args Validated arguments.
 * @param ctx Collaborators.
 * @returns the outcome
 */
async function run(
  args: { readonly repo: string; readonly pr: number; readonly agent: string },
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const { api, signal } = ctx;
  const options = { signal };
  const deps: ResolverDeps = { api, apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl };
  const errCtx: ErrorContext = { apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl, repo: args.repo, pr: args.pr };

  const agent = await resolveAgentByName(deps, args.agent, options);
  if (!agent.ok) return agent.outcome;
  const pull = await resolvePull(deps, args.repo, args.pr, { ...options, sync: true });
  if (!pull.ok) return pull.outcome;

  const detail = await attempt(() => api.loadPullDetail(pull.value.pr_id, options), errCtx);
  if (!detail.ok) return detail.outcome;

  const active = await attempt(() => api.activeRuns(pull.value.pr_id, options), errCtx);
  if (!active.ok) return active.outcome;
  const existing = active.value.find((r) => r.agent_id === agent.value.id);

  let runId: string;
  let attached: boolean;
  if (existing) {
    runId = existing.run_id;
    attached = true;
  } else {
    const started = await attempt(() => api.startReview(pull.value.pr_id, agent.value.id, options), errCtx);
    if (!started.ok) return started.outcome;
    runId = started.value.run_id;
    attached = false;
  }
  ctx.logger.info('run_agent_on_pr.waiting', { run_id: runId, attached });

  const repo = pull.value.repo_full_name;
  const waited = await waitForRun(api, runId, {
    budgetMs: ctx.config.runTimeoutMs,
    clock: ctx.clock,
    sleep: ctx.sleep,
    progress: ctx.progress,
    signal,
  });
  ctx.logger.info('run_agent_on_pr.ended', { run_id: runId, state: waited.state });

  switch (waited.state) {
    case 'terminal':
      return waited.run.status === 'done'
        ? doneOutcome(waited.run, repo, args.pr, attached)
        : badRunOutcome(waited.run, ctx.config.webUrl);
    case 'budget': {
      const still = messages.runStillRunning(
        runId,
        'The review is still running after the wait budget; it keeps running in DevDigest.',
      );
      return ok(still.headline, { ...still.data, attached }, still.next);
    }
    case 'aborted':
      return fail(
        'request_cancelled',
        `The call was cancelled while waiting; review run ${runId} keeps running in DevDigest`,
        `Call get_findings with run_id="${runId}" later to read the result.`,
      );
    case 'unavailable':
      return lostContactOutcome(waited.failure, runId, { ...errCtx, runId });
    case 'failed_call':
      return failureToOutcome(waited.failure, { ...errCtx, runId });
  }
}

export const runAgentOnPr = defineTool({
  name: 'run_agent_on_pr',
  description:
    "Run one DevDigest reviewer agent on a GitHub PR and wait for the result. repo='owner/name', pr=number, agent=name from list_agents. Returns verdict, score and top findings; calls a paid LLM. If still running after the wait budget, returns run_id for get_findings.",
  inputShape: {
    repo: z.string().min(3).max(200).describe("Connected repo as 'owner/name'."),
    pr: z.number().int().min(1).max(MAX_PR_NUMBER).describe('Pull request number.'),
    agent: z.string().min(1).max(100).describe('Agent name exactly as listed by list_agents.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: run,
});
