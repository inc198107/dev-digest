import { z } from 'zod';
import { attempt, errorToOutcome, type ErrorContext } from '../application/api-errors.js';
import { ApiFailure, type BlastRadiusView } from '../application/ports.js';
import { resolvePull } from '../application/resolvers.js';
import { defineTool, type ToolArgs, type ToolContext } from '../application/tool.js';
import { blastHeadline, blastNext, buildBlastPayload } from '../domain/blast-payload.js';
import * as messages from '../domain/messages.js';
import { ok, type ToolOutcome } from '../domain/outcome.js';
import { parseRepoRef } from '../domain/repo-ref.js';

/** Description shown to the model: what it returns and when to call it (at most 300 chars). */
const DESCRIPTION =
  "Show what a PR can break: the symbols it changes, their callers (file:line) and the HTTP endpoints and cron jobs that depend on them, from DevDigest's repo index. repo='owner/name', pr=number. Call before reviewing or merging a PR.";

/** Largest PR number accepted. */
const MAX_PR_NUMBER = 1_000_000;

/** Wording of the 429 hint for this route. */
const RATE_LIMIT_NOTE = 'blast radius reads are limited to 60 per minute';

const inputShape = {
  repo: z.string().min(1).max(200),
  pr: z.number().int().min(1).max(MAX_PR_NUMBER),
};

type Args = ToolArgs<typeof inputShape>;

/**
 * Handler: resolve the PR (syncing it when needed), fill its files, read the map, word it.
 * @param args Validated arguments.
 * @param ctx Collaborators.
 * @returns the outcome
 */
async function run(args: Args, ctx: ToolContext): Promise<ToolOutcome> {
  const { api, signal } = ctx;
  const options = { signal };
  const deps = { api, apiUrl: ctx.config.apiUrl, webUrl: ctx.config.webUrl };
  const repo = parseRepoRef(args.repo)?.fullName ?? args.repo;
  const errCtx: ErrorContext = { apiUrl: deps.apiUrl, webUrl: deps.webUrl, repo, pr: args.pr };

  const pull = await resolvePull(deps, args.repo, args.pr, { ...options, sync: true });
  if (!pull.ok) return pull.outcome;

  const detail = await attempt(() => api.loadPullDetail(pull.value.pr_id, options), errCtx);
  if (!detail.ok) return detail.outcome;

  let view: BlastRadiusView;
  try {
    view = await api.blastRadius(pull.value.pr_id, options);
  } catch (error) {
    if (error instanceof ApiFailure && error.kind === 'not_found') return messages.prNotFound(repo, args.pr, deps.webUrl);
    if (error instanceof ApiFailure && error.kind === 'rate_limited') return messages.rateLimited(RATE_LIMIT_NOTE);
    return errorToOutcome(error, errCtx);
  }

  const payload = buildBlastPayload(view);
  return ok(
    blastHeadline(view, { repo, pr: args.pr }),
    { ...payload },
    blastNext(view, { webUrl: deps.webUrl, repoId: pull.value.repo_id, number: pull.value.number }),
  );
}

/** The `get_blast_radius` tool (R12): changed symbols, their callers, endpoints and crons for a PR. */
export const getBlastRadiusTool = defineTool({
  name: 'get_blast_radius',
  description: DESCRIPTION,
  inputShape,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  handler: run,
});
