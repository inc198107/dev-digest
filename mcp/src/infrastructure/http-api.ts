import { z } from 'zod';
import { ApiFailure, type CallOptions, type DevDigestApi } from '../application/ports.js';
import { type Logger, silentLogger } from '../logger.js';
import {
  ActiveRunViewSchema,
  AgentViewSchema,
  BlastRadiusViewSchema,
  ConventionListViewSchema,
  ErrorEnvelopeSchema,
  LookupDetailsSchema,
  PrBriefStateViewSchema,
  PullLookupViewSchema,
  RepoViewSchema,
  ReviewViewSchema,
  RunViewSchema,
  StartReviewResponseSchema,
} from './api-views.js';

/** Request timeouts (A17). */
export interface HttpTimeouts {
  /** Plain reads. */
  readonly readMs: number;
  /** Routes that talk to GitHub: `GET /repos/:id/pulls`, `GET /pulls/:id`. */
  readonly slowMs: number;
  /** `POST /pulls/:id/review`. */
  readonly startMs: number;
}

/** Default timeouts (A17): 15 s reads, 60 s GitHub-backed reads, 30 s review start. */
export const DEFAULT_TIMEOUTS: HttpTimeouts = { readMs: 15_000, slowMs: 60_000, startMs: 30_000 };

/** The part of `fetch` this adapter uses; the global `fetch` fits. */
export type HttpFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<Response>;

/** Options of {@link createHttpApi}. */
export interface HttpApiOptions {
  /** API base URL without a trailing slash. */
  readonly baseUrl: string;
  /** Injected fetch (the global one in production, a fake in tests). */
  readonly fetch: HttpFetch;
  readonly logger?: Logger;
  readonly timeouts?: HttpTimeouts;
}

interface RequestSpec<T> {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  /** Route template for logs and errors, e.g. `GET /runs/:id`. */
  readonly route: string;
  readonly timeoutMs: number;
  readonly schema: z.ZodType<T>;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

/**
 * Extracts a lookup-404 reason from an error envelope.
 * @param details The envelope `details` value.
 * @returns reason and repo id, when present and valid
 */
function lookupDetails(details: unknown): { reason?: 'repo_not_connected' | 'pr_not_synced'; repoId?: string } {
  const parsed = LookupDetailsSchema.safeParse(details);
  if (!parsed.success) return {};
  return {
    ...(parsed.data.reason === undefined ? {} : { reason: parsed.data.reason }),
    ...(parsed.data.repo_id === undefined ? {} : { repoId: parsed.data.repo_id }),
  };
}

/**
 * Creates the fetch-based {@link DevDigestApi}. Every failure is an {@link ApiFailure}:
 * network errors -> `unreachable`, own timeout -> `timeout`, caller abort -> `aborted`,
 * HTTP 429 -> `rate_limited` (by status, A13), 404 -> `not_found` (with the lookup `reason`),
 * other non-2xx -> `http_error`, malformed body -> `bad_response`. The only non-GET request
 * is `POST /pulls/:id/review`. Logs carry route templates, statuses and durations only (A28).
 * @param options Base URL, fetch, logger and timeouts.
 * @returns the API adapter
 */
export function createHttpApi(options: HttpApiOptions): DevDigestApi {
  const logger = options.logger ?? silentLogger;
  const timeouts = options.timeouts ?? DEFAULT_TIMEOUTS;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  /**
   * Performs one request and returns the validated body.
   * @param spec Request description.
   * @returns the parsed body
   */
  async function request<T>(spec: RequestSpec<T>): Promise<T> {
    const started = performance.now();
    const timeout = AbortSignal.timeout(spec.timeoutMs);
    const signal = spec.signal ? AbortSignal.any([timeout, spec.signal]) : timeout;
    const fail = (init: Omit<ConstructorParameters<typeof ApiFailure>[0], 'route'>): ApiFailure => {
      logger.warn('http_failure', {
        route: spec.route,
        kind: init.kind,
        status: init.status ?? null,
        ms: Math.round(performance.now() - started),
      });
      return new ApiFailure({ ...init, route: spec.route });
    };

    const headers: Record<string, string> = { accept: 'application/json' };
    if (spec.body !== undefined) headers['content-type'] = 'application/json';

    let response: Response;
    let text: string;
    try {
      response = await options.fetch(`${baseUrl}${spec.path}`, {
        method: spec.method,
        headers,
        ...(spec.body === undefined ? {} : { body: JSON.stringify(spec.body) }),
        signal,
      });
      text = await response.text();
    } catch {
      if (spec.signal?.aborted) throw fail({ kind: 'aborted' });
      if (timeout.aborted) throw fail({ kind: 'timeout' });
      throw fail({ kind: 'unreachable' });
    }

    const status = response.status;
    logger.info('http', {
      route: spec.route,
      status,
      ms: Math.round(performance.now() - started),
    });

    if (status < 200 || status >= 300) {
      if (status === 429) throw fail({ kind: 'rate_limited', status });
      let envelope: z.infer<typeof ErrorEnvelopeSchema> = {};
      try {
        const parsedEnvelope = ErrorEnvelopeSchema.safeParse(JSON.parse(text));
        if (parsedEnvelope.success) envelope = parsedEnvelope.data;
      } catch {
        envelope = {};
      }
      const apiMessage = envelope.error?.message;
      if (status === 404) {
        throw fail({
            kind: 'not_found',
            status,
            ...(apiMessage === undefined ? {} : { apiMessage }),
            ...lookupDetails(envelope.error?.details),
        });
      }
      throw fail({ kind: 'http_error', status, ...(apiMessage === undefined ? {} : { apiMessage }) });
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw fail({ kind: 'bad_response', status });
    }
    const parsed = spec.schema.safeParse(json);
    if (!parsed.success) throw fail({ kind: 'bad_response', status });
    return parsed.data;
  }

  const enc = encodeURIComponent;
  const read = (o?: CallOptions) => (o?.signal ? { signal: o.signal } : {});

  return {
    listAgents: (o) =>
      request({ method: 'GET', path: '/agents', route: 'GET /agents', timeoutMs: timeouts.readMs, schema: z.array(AgentViewSchema), ...read(o) }),

    listRepos: (o) =>
      request({ method: 'GET', path: '/repos', route: 'GET /repos', timeoutMs: timeouts.readMs, schema: z.array(RepoViewSchema), ...read(o) }),

    lookupPull: (repo, number, o) =>
      request({
        method: 'GET',
        path: `/pulls/lookup?${new URLSearchParams({ repo, number: String(number) }).toString()}`,
        route: 'GET /pulls/lookup',
        timeoutMs: timeouts.readMs,
        schema: PullLookupViewSchema,
        ...read(o),
      }),

    syncRepoPulls: async (repoId, o) => {
      await request({
        method: 'GET',
        path: `/repos/${enc(repoId)}/pulls`,
        route: 'GET /repos/:id/pulls',
        timeoutMs: timeouts.slowMs,
        schema: z.unknown(),
        ...read(o),
      });
    },

    loadPullDetail: async (prId, o) => {
      await request({
        method: 'GET',
        path: `/pulls/${enc(prId)}`,
        route: 'GET /pulls/:id',
        timeoutMs: timeouts.slowMs,
        schema: z.unknown(),
        ...read(o),
      });
    },

    activeRuns: (prId, o) =>
      request({
        method: 'GET',
        path: `/pulls/${enc(prId)}/runs/active`,
        route: 'GET /pulls/:id/runs/active',
        timeoutMs: timeouts.readMs,
        schema: z.array(ActiveRunViewSchema),
        ...read(o),
      }),

    startReview: async (prId, agentId, o) => {
      const route = 'POST /pulls/:id/review';
      const response = await request({
        method: 'POST',
        path: `/pulls/${enc(prId)}/review`,
        route,
        timeoutMs: timeouts.startMs,
        schema: StartReviewResponseSchema,
        body: { agentId },
        ...read(o),
      });
      const run = response.runs[0];
      if (!run) throw new ApiFailure({ kind: 'bad_response', route });
      return run;
    },

    getRun: (runId, o) =>
      request({
        method: 'GET',
        path: `/runs/${enc(runId)}`,
        route: 'GET /runs/:id',
        timeoutMs: timeouts.readMs,
        schema: RunViewSchema,
        ...read(o),
      }),

    reviewsForPull: (prId, o) =>
      request({
        method: 'GET',
        path: `/pulls/${enc(prId)}/reviews`,
        route: 'GET /pulls/:id/reviews',
        timeoutMs: timeouts.readMs,
        schema: z.array(ReviewViewSchema),
        ...read(o),
      }),

    conventions: (repoId, o) =>
      request({
        method: 'GET',
        path: `/repos/${enc(repoId)}/conventions`,
        route: 'GET /repos/:id/conventions',
        timeoutMs: timeouts.readMs,
        schema: ConventionListViewSchema,
        ...read(o),
      }),

    /**
     * Uses the slow timeout: with no usable index the API falls back to a best-effort ripgrep
     * scan of the clone, which can outlast the 15 s read timeout on a big repo.
     */
    blastRadius: (prId, o) =>
      request({
        method: 'GET',
        path: `/pulls/${enc(prId)}/blast`,
        route: 'GET /pulls/:id/blast',
        timeoutMs: timeouts.slowMs,
        schema: BlastRadiusViewSchema,
        ...read(o),
      }),

    prBrief: (prId, o) =>
      request({
        method: 'GET',
        path: `/pulls/${enc(prId)}/brief`,
        route: 'GET /pulls/:id/brief',
        timeoutMs: timeouts.readMs,
        schema: PrBriefStateViewSchema,
        ...read(o),
      }),
  };
}
