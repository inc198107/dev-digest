/** Stable machine-readable error codes of tool failures (D4, R15). */
export const ERROR_CODES = [
  'api_unreachable',
  'repo_not_connected',
  'pr_not_found',
  'agent_not_found',
  'agent_disabled',
  'rate_limited',
  'run_failed',
  'run_cancelled',
  'run_not_found',
  'no_review',
  'invalid_arguments',
  'not_implemented',
  'api_error',
  'request_timeout',
  'request_cancelled',
  'bad_response',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * A successful tool result. `headline` and `next` are written by this server and trusted;
 * `data` is derived from repo content and must be presented as untrusted (A19).
 */
export interface OkOutcome {
  readonly kind: 'ok';
  /** One trusted sentence summarising the result. */
  readonly headline: string;
  /** Result payload; serialised as the JSON inside the untrusted block of the text result. */
  readonly data: Record<string, unknown>;
  /** Optional trusted hint about what to call next. */
  readonly next?: string;
}

/** A failed tool result that always tells the model what to do next (R15). */
export interface ErrorOutcome {
  readonly kind: 'error';
  readonly code: ErrorCode;
  readonly message: string;
  readonly next: string;
}

/** What a tool handler returns; `presentation/result.ts` turns it into a `CallToolResult`. */
export type ToolOutcome = OkOutcome | ErrorOutcome;

/** Either a value or the error outcome the caller should return as is. */
export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly outcome: ErrorOutcome };

/**
 * Builds a successful outcome.
 * @param headline Trusted one-line summary.
 * @param data Payload object.
 * @param next Optional trusted next step.
 * @returns the outcome
 */
export function ok(headline: string, data: Record<string, unknown>, next?: string): OkOutcome {
  return next === undefined ? { kind: 'ok', headline, data } : { kind: 'ok', headline, data, next };
}

/**
 * Builds an error outcome.
 * @param code Stable error code.
 * @param message What went wrong.
 * @param next What to do about it.
 * @returns the outcome
 */
export function fail(code: ErrorCode, message: string, next: string): ErrorOutcome {
  return { kind: 'error', code, message, next };
}

/**
 * Wraps a value into a successful {@link Result}.
 * @param value The value.
 * @returns the result
 */
export function good<T>(value: T): Result<T> {
  return { ok: true, value };
}

/**
 * Wraps an error outcome into a failed {@link Result}.
 * @param outcome The error outcome.
 * @returns the result
 */
export function bad<T = never>(outcome: ErrorOutcome): Result<T> {
  return { ok: false, outcome };
}
