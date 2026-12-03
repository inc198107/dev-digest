import { type ErrorOutcome, type Result, bad, good } from '../domain/outcome.js';
import * as messages from '../domain/messages.js';
import { ApiFailure } from './ports.js';

/** What the mapping needs to word an API failure for the model. */
export interface ErrorContext {
  readonly apiUrl: string;
  readonly webUrl: string;
  /** `owner/name` being addressed, for repo/PR messages. */
  readonly repo?: string;
  /** PR number being addressed. */
  readonly pr?: number;
  /** Run id being addressed: a plain 404 then means "run not found". */
  readonly runId?: string;
  /** Connected repos to suggest when the repo is not connected. */
  readonly connectedRepos?: readonly string[];
}

/**
 * Turns an API failure into the error outcome the model sees. The text never contains response
 * bodies; only a truncated envelope `message` is echoed for HTTP errors.
 * @param failure The failure thrown by a {@link DevDigestApi} call.
 * @param ctx Wording context.
 * @returns the error outcome
 */
export function failureToOutcome(failure: ApiFailure, ctx: ErrorContext): ErrorOutcome {
  switch (failure.kind) {
    case 'unreachable':
      return messages.apiUnreachable(ctx.apiUrl);
    case 'timeout':
      return messages.requestTimeout(ctx.apiUrl);
    case 'aborted':
      return messages.requestCancelled();
    case 'rate_limited':
      return messages.rateLimited();
    case 'bad_response':
      return messages.badResponse(failure.route);
    case 'not_found':
      if (failure.reason === 'repo_not_connected') {
        return messages.repoNotConnected(ctx.repo ?? 'the repo', ctx.webUrl, ctx.connectedRepos ?? []);
      }
      if (failure.reason === 'pr_not_synced') {
        return messages.prNotFound(ctx.repo ?? 'the repo', ctx.pr ?? 0, ctx.webUrl);
      }
      if (ctx.runId !== undefined) return messages.runNotFound(ctx.runId);
      return messages.apiError(404, failure.apiMessage);
    case 'http_error':
      return messages.apiError(failure.status ?? 500, failure.apiMessage);
  }
}

/**
 * Maps any thrown value to an error outcome. Unknown (non-API) errors become a generic
 * `api_error` without their message or stack, so internals never reach the model.
 * @param error Thrown value.
 * @param ctx Wording context.
 * @returns the error outcome
 */
export function errorToOutcome(error: unknown, ctx: ErrorContext): ErrorOutcome {
  if (error instanceof ApiFailure) return failureToOutcome(error, ctx);
  return messages.apiError(500, 'unexpected internal error in the DevDigest MCP server');
}

/**
 * Runs an API call and converts an {@link ApiFailure} into a failed {@link Result}.
 * Non-API errors are mapped by {@link errorToOutcome} as well.
 * @param call The API call.
 * @param ctx Wording context.
 * @returns the value or the error outcome to return from the handler
 */
export async function attempt<T>(call: () => Promise<T>, ctx: ErrorContext): Promise<Result<T>> {
  try {
    return good(await call());
  } catch (error) {
    return bad(errorToOutcome(error, ctx));
  }
}
