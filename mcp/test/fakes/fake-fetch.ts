import type { HttpFetch } from '../../src/infrastructure/http-api.js';

/** One request seen by the fake fetch. */
export interface SeenRequest {
  readonly url: string;
  readonly method: string;
  readonly body: string | undefined;
}

/** Fake fetch plus the requests it saw. */
export interface FakeFetch {
  readonly fetch: HttpFetch;
  readonly seen: SeenRequest[];
}

/**
 * Creates a fetch that answers every request with `respond`.
 * @param respond Builds the response (or throws, to simulate a network error).
 * @returns the fake
 */
export function createFakeFetch(
  respond: (req: SeenRequest, signal: AbortSignal) => Response | Promise<Response>,
): FakeFetch {
  const seen: SeenRequest[] = [];
  const fakeFetch: HttpFetch = async (url, init) => {
    const req: SeenRequest = { url, method: init.method, body: init.body };
    seen.push(req);
    return respond(req, init.signal);
  };
  return { fetch: fakeFetch, seen };
}

/**
 * Builds a JSON response.
 * @param body Body value.
 * @param status HTTP status.
 * @returns the response
 */
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
