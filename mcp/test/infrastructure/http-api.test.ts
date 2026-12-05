import { describe, expect, it } from 'vitest';
import { ApiFailure, type DevDigestApi } from '../../src/application/ports.js';
import { createHttpApi } from '../../src/infrastructure/http-api.js';
import { createFakeFetch, json, type FakeFetch } from '../fakes/fake-fetch.js';
import { activeRun, agent, blast, briefState, convention, pull, repo, review, run } from '../fixtures/api-responses.js';

const BASE = 'http://localhost:3001';

function apiWith(fake: FakeFetch, timeouts?: { readMs: number; slowMs: number; startMs: number }): DevDigestApi {
  return createHttpApi({ baseUrl: `${BASE}/`, fetch: fake.fetch, ...(timeouts ? { timeouts } : {}) });
}

async function failureOf(promise: Promise<unknown>): Promise<ApiFailure> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiFailure);
    return error as ApiFailure;
  }
  throw new Error('expected the call to fail');
}

describe('createHttpApi success paths', () => {
  it('reads every GET route with the right URL and parses the body', async () => {
    const fake = createFakeFetch((req) => {
      const path = req.url.slice(BASE.length);
      if (path === '/agents') return json([{ ...agent(), system_prompt: 'SECRET PROMPT', extra: 1 }]);
      if (path === '/repos') return json([repo()]);
      if (path.startsWith('/pulls/lookup')) return json(pull());
      if (path === '/repos/repo-1/pulls') return json([{ number: 1 }]);
      if (path === '/pulls/pr-482') return json({ anything: true });
      if (path === '/pulls/pr-482/runs/active') return json([activeRun()]);
      if (path === '/runs/run-1') return json(run());
      if (path === '/pulls/pr-482/reviews') return json([review()]);
      if (path === '/repos/repo-1/conventions') return json({ candidates: [convention()], last_scan_at: null });
      throw new Error(`unexpected ${path}`);
    });
    const api = apiWith(fake);

    const agents = await api.listAgents();
    expect(agents).toEqual([agent()]);
    expect(JSON.stringify(agents)).not.toContain('SECRET PROMPT');
    expect(await api.listRepos()).toEqual([repo()]);
    expect(await api.lookupPull('acme/payments-api', 482)).toEqual(pull());
    await api.syncRepoPulls('repo-1');
    await api.loadPullDetail('pr-482');
    expect(await api.activeRuns('pr-482')).toEqual([activeRun()]);
    expect((await api.getRun('run-1')).status).toBe('done');
    expect(await api.reviewsForPull('pr-482')).toHaveLength(1);
    expect((await api.conventions('repo-1')).candidates).toHaveLength(1);
    expect(fake.seen.map((r) => r.url)).toContain(`${BASE}/pulls/lookup?repo=acme%2Fpayments-api&number=482`);
  });

  it('starts a review with POST {agentId} and returns the first run', async () => {
    const fake = createFakeFetch(() =>
      json({ pr_id: 'pr-482', runs: [{ run_id: 'run-7', agent_id: 'agent-1', agent_name: 'Security Reviewer' }], reviews: [] }),
    );
    const started = await apiWith(fake).startReview('pr-482', 'agent-1');
    expect(started.run_id).toBe('run-7');
    expect(fake.seen[0]).toMatchObject({ method: 'POST', url: `${BASE}/pulls/pr-482/review`, body: '{"agentId":"agent-1"}' });
  });

  it('reports bad_response when a review start returns no runs', async () => {
    const fake = createFakeFetch(() => json({ pr_id: 'x', runs: [], reviews: [] }));
    expect((await failureOf(apiWith(fake).startReview('p', 'a'))).kind).toBe('bad_response');
  });

  it('only ever sends GET plus one POST /pulls/:id/review across all methods', async () => {
    const fake = createFakeFetch((req) => {
      if (req.method === 'POST') return json({ pr_id: 'p', runs: [{ run_id: 'r', agent_id: 'a', agent_name: 'n' }], reviews: [] });
      if (req.url.includes('/pulls/lookup')) return json(pull());
      if (req.url.endsWith('/conventions')) return json({ candidates: [], last_scan_at: null });
      if (req.url.endsWith('/blast')) return json(blast());
      if (req.url.endsWith('/brief')) return json(briefState());
      if (req.url.endsWith('/runs/active') || req.url.endsWith('/reviews') || req.url.endsWith('/agents') || req.url.endsWith('/repos')) return json([]);
      if (req.url.includes('/runs/')) return json(run());
      return json({});
    });
    const api = apiWith(fake);
    await api.listAgents();
    await api.listRepos();
    await api.lookupPull('a/b', 1);
    await api.syncRepoPulls('r');
    await api.loadPullDetail('p');
    await api.activeRuns('p');
    await api.startReview('p', 'a');
    await api.getRun('r');
    await api.reviewsForPull('p');
    await api.conventions('r');
    await api.blastRadius('p');
    await api.prBrief('p');
    const writes = fake.seen.filter((r) => r.method !== 'GET');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: 'POST', url: `${BASE}/pulls/p/review` });
  });

  it('reads GET /pulls/:id/blast, strips unknown keys and maps 404, 429 and a bad body', async () => {
    const ok = createFakeFetch(() => json({ ...blast(), extra: 'x' }));
    const view = await apiWith(ok).blastRadius('pr-482');
    expect(view).toEqual(blast());
    expect(ok.seen[0]?.url).toBe(`${BASE}/pulls/pr-482/blast`);

    const missing = createFakeFetch(() => json({ error: { code: 'not_found', message: 'Pull request not found' } }, 404));
    const f404 = await failureOf(apiWith(missing).blastRadius('p'));
    expect([f404.kind, f404.route]).toEqual(['not_found', 'GET /pulls/:id/blast']);

    const limited = createFakeFetch(() => json({ error: { message: 'slow down' } }, 429));
    expect((await failureOf(apiWith(limited).blastRadius('p'))).kind).toBe('rate_limited');

    const bad = createFakeFetch(() => json({ ...blast(), reason: 'bogus' }));
    expect((await failureOf(apiWith(bad).blastRadius('p'))).kind).toBe('bad_response');
  });

  it('reads GET /pulls/:id/brief with GET only, strips unknown keys and maps 404, 429 and a bad body', async () => {
    const ok = createFakeFetch(() => json({ ...briefState(), extra: 'x' }));
    const view = await apiWith(ok).prBrief('pr-482');
    expect(view).toEqual(briefState());
    expect(ok.seen.map((r) => [r.method, r.url])).toEqual([['GET', `${BASE}/pulls/pr-482/brief`]]);

    const missing = createFakeFetch(() => json({ error: { code: 'not_found', message: 'PR not found' } }, 404));
    const f404 = await failureOf(apiWith(missing).prBrief('p'));
    expect([f404.kind, f404.route]).toEqual(['not_found', 'GET /pulls/:id/brief']);

    const limited = createFakeFetch(() => json({ error: { code: 'rate_limited' } }, 429));
    expect((await failureOf(apiWith(limited).prBrief('p'))).kind).toBe('rate_limited');

    const bad = createFakeFetch(() => json({ brief: null, generating: 'yes' }));
    expect((await failureOf(apiWith(bad).prBrief('p'))).kind).toBe('bad_response');
  });

  it('gives the blast call the slow timeout, not the read timeout', async () => {
    const delayed = (): FakeFetch =>
      createFakeFetch(
        (_req, signal) =>
          new Promise<Response>((resolve, reject) => {
            const timer = setTimeout(() => resolve(json(blast())), 150);
            signal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(signal.reason);
            });
          }),
      );
    const timeouts = { readMs: 30, slowMs: 2_000, startMs: 2_000 };
    expect(await apiWith(delayed(), timeouts).blastRadius('p')).toEqual(blast());
    expect((await failureOf(apiWith(delayed(), timeouts).listRepos())).kind).toBe('timeout');
  });

  it('url-encodes ids in paths', async () => {
    const fake = createFakeFetch(() => json(run()));
    await apiWith(fake).getRun('a/b?c');
    expect(fake.seen[0]?.url).toBe(`${BASE}/runs/a%2Fb%3Fc`);
  });
});

describe('createHttpApi failures', () => {
  it('maps lookup 404 reasons from the error envelope', async () => {
    const notConnected = createFakeFetch(() =>
      json({ error: { code: 'not_found', message: 'Repository is not connected', details: { reason: 'repo_not_connected' } } }, 404),
    );
    const f1 = await failureOf(apiWith(notConnected).lookupPull('a/b', 1));
    expect([f1.kind, f1.reason, f1.status]).toEqual(['not_found', 'repo_not_connected', 404]);

    const notSynced = createFakeFetch(() =>
      json({ error: { code: 'not_found', message: 'PR not synced', details: { reason: 'pr_not_synced', repo_id: 'repo-1' } } }, 404),
    );
    const f2 = await failureOf(apiWith(notSynced).lookupPull('a/b', 1));
    expect([f2.kind, f2.reason, f2.repoId]).toEqual(['not_found', 'pr_not_synced', 'repo-1']);
  });

  it('keeps a plain run 404 without a reason', async () => {
    const fake = createFakeFetch(() => json({ error: { code: 'not_found', message: 'Run not found' } }, 404));
    const f = await failureOf(apiWith(fake).getRun('r'));
    expect([f.kind, f.reason, f.route]).toEqual(['not_found', undefined, 'GET /runs/:id']);
  });

  it('recognises rate limiting by status regardless of the envelope code', async () => {
    const fake = createFakeFetch(() => json({ error: { code: 'internal_error', message: 'Rate limit exceeded' } }, 429));
    expect((await failureOf(apiWith(fake).startReview('p', 'a'))).kind).toBe('rate_limited');
  });

  it('maps a 500 with an envelope to http_error carrying the message', async () => {
    const fake = createFakeFetch(() => json({ error: { code: 'internal_error', message: 'boom' } }, 500));
    const f = await failureOf(apiWith(fake).listAgents());
    expect([f.kind, f.status, f.apiMessage]).toEqual(['http_error', 500, 'boom']);
  });

  it('maps a non-JSON error body to http_error without leaking it', async () => {
    const fake = createFakeFetch(() => new Response('<html>stack trace at /srv/app.js</html>', { status: 502 }));
    const f = await failureOf(apiWith(fake).listAgents());
    expect([f.kind, f.status, f.apiMessage]).toEqual(['http_error', 502, undefined]);
    expect(f.message).not.toContain('stack trace');
  });

  it('maps a network TypeError to unreachable', async () => {
    const fake = createFakeFetch(() => {
      throw new TypeError('fetch failed');
    });
    expect((await failureOf(apiWith(fake).listRepos())).kind).toBe('unreachable');
  });

  it('maps its own timeout to timeout', async () => {
    const fake = createFakeFetch(
      (_req, signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const api = apiWith(fake, { readMs: 20, slowMs: 20, startMs: 20 });
    expect((await failureOf(api.listRepos())).kind).toBe('timeout');
  });

  it('maps a caller abort to aborted', async () => {
    const controller = new AbortController();
    const fake = createFakeFetch(
      (_req, signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const pending = failureOf(apiWith(fake).listRepos({ signal: controller.signal }));
    controller.abort();
    expect((await pending).kind).toBe('aborted');
  });

  it('maps a wrongly shaped 200 body and invalid JSON to bad_response', async () => {
    const wrongShape = createFakeFetch(() => json([{ id: 1 }]));
    expect((await failureOf(apiWith(wrongShape).listAgents())).kind).toBe('bad_response');
    const notJson = createFakeFetch(() => new Response('nope', { status: 200 }));
    expect((await failureOf(apiWith(notJson).listAgents())).kind).toBe('bad_response');
  });

  it('never puts response text into the failure message of a bad response', async () => {
    const fake = createFakeFetch(() => json({ secret: 'TOP-SECRET-BODY' }));
    const f = await failureOf(apiWith(fake).getRun('r'));
    expect(f.message).not.toContain('TOP-SECRET-BODY');
    expect(f.stack ?? '').not.toContain('TOP-SECRET-BODY');
  });
});
