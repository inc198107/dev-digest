import { z } from 'zod';
import { errorToOutcome, type ErrorContext } from '../application/api-errors.js';
import { ApiFailure, type PrBriefStateView } from '../application/ports.js';
import { resolvePull } from '../application/resolvers.js';
import { defineTool, type ToolArgs, type ToolContext } from '../application/tool.js';
import { briefHeadline, briefNext, buildBriefPayload } from '../domain/brief-payload.js';
import * as messages from '../domain/messages.js';
import { ok, type ToolOutcome } from '../domain/outcome.js';
import { parseRepoRef } from '../domain/repo-ref.js';

/** Description shown to the model: what it returns and when to call it (at most 300 chars). */
const DESCRIPTION =
  "Read the PR Brief DevDigest stored for a PR: summary, risk areas (each with a file) and review focus (file:line - reason), plus missing inputs and whether it is outdated. repo='owner/name', pr=number. Call before reviewing a PR; it never generates a brief.";

/** Largest PR number accepted. */
const MAX_PR_NUMBER = 1_000_000;

/** Wording of the 429 hint: the global API limit applies to this route. */
const RATE_LIMIT_NOTE = 'DevDigest API requests are limited to 120 per minute';

const inputShape = {
  repo: z.string().min(1).max(200),
  pr: z.number().int().min(1).max(MAX_PR_NUMBER),
};

type Args = ToolArgs<typeof inputShape>;

/**
 * Handler: resolve the PR (no sync, no detail load: this tool must stay free of side effects and
 * GitHub calls), read the stored brief, word it.
 * @param args Validated arguments.
 * @param ctx Collaborators.
 * @returns the outcome
 */
async function run(args: Args, ctx: ToolContext): Promise<ToolOutcome> {
  const { api, signal } = ctx;
  const deps = { api, apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl };
  const repo = parseRepoRef(args.repo)?.fullName ?? args.repo;
  const errCtx: ErrorContext = { apiUrl: deps.apiUrl, webUrl: deps.webUrl, repo, pr: args.pr };

  const pull = await resolvePull(deps, args.repo, args.pr, { signal });
  if (!pull.ok) return pull.outcome;

  let state: PrBriefStateView;
  try {
    state = await api.prBrief(pull.value.pr_id, { signal });
  } catch (error) {
    if (error instanceof ApiFailure && error.kind === 'not_found') return messages.prNotFound(repo, args.pr, deps.webUrl);
    if (error instanceof ApiFailure && error.kind === 'rate_limited') return messages.rateLimited(RATE_LIMIT_NOTE);
    return errorToOutcome(error, errCtx);
  }

  return ok(
    briefHeadline(state, { repo, pr: args.pr }),
    { ...buildBriefPayload(state) },
    briefNext(state, { webUrl: deps.webUrl, repoId: pull.value.repo_id, number: pull.value.number }),
  );
}

/** The `get_pr_brief` tool (SPEC-02): the stored PR brief, read-only, never generates. */
export const getPrBriefTool = defineTool({
  name: 'get_pr_brief',
  description: DESCRIPTION,
  inputShape,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  handler: run,
});
