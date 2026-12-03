import { describe, expect, it } from 'vitest';
import { type ErrorContext, errorToOutcome, failureToOutcome } from '../../src/application/api-errors.js';
import { ApiFailure } from '../../src/application/ports.js';
import { resolveAgentByName, resolvePull, resolveRepo, type ResolverDeps } from '../../src/application/resolvers.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { agent, pull, repo } from '../fixtures/api-responses.js';

const WEB = 'http://localhost:3000';
const API = 'http://localhost:3001';

function setup(): { api: FakeApi; deps: ResolverDeps } {
  const api = createFakeApi();
  return { api, deps: { api, apiUrl: API, webUrl: WEB } };
}

function errorOf(result: { ok: boolean; outcome?: { code: string; message: string; next: string } }) {
  expect(result.ok).toBe(false);
  return result.outcome as { code: string; message: string; next: string };
}

describe('resolveAgentByName', () => {
  it('matches ignoring case and spaces', async () => {
    const { api, deps } = setup();
    api.agents = [agent({ id: 'a1', name: 'Security Reviewer' })];
    const r = await resolveAgentByName(deps, '  security reviewer ');
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ id: 'a1' }) });
  });

  it('lists enabled agents when the name is unknown', async () => {
    const { api, deps } = setup();
    api.agents = [agent({ name: 'B' }), agent({ id: '2', name: 'A' }), agent({ id: '3', name: 'Off', enabled: false })];
    const e = errorOf(await resolveAgentByName(deps, 'zzz'));
    expect(e.code).toBe('agent_not_found');
    expect(e.message).toBe("Agent 'zzz' not found. Call list_agents (available: A, B)");
  });

  it('rejects a disabled agent unless allowed', async () => {
    const { api, deps } = setup();
    api.agents = [agent({ name: 'Off', enabled: false })];
    expect(errorOf(await resolveAgentByName(deps, 'off')).code).toBe('agent_disabled');
    expect((await resolveAgentByName(deps, 'off', { requireEnabled: false })).ok).toBe(true);
  });

  it('maps an unreachable API to api_unreachable', async () => {
    const { api, deps } = setup();
    api.failures.listAgents = [new ApiFailure({ kind: 'unreachable', route: 'GET /agents' })];
    const e = errorOf(await resolveAgentByName(deps, 'x'));
    expect(e.code).toBe('api_unreachable');
    expect(e.message).toBe(`DevDigest API not reachable at ${API}; start it with ./scripts/dev.sh`);
  });
});

describe('resolveRepo', () => {
  it('finds a repo ignoring case', async () => {
    const { api, deps } = setup();
    api.repos = [repo({ id: 'r9', full_name: 'Acme/Payments-API' })];
    expect(await resolveRepo(deps, 'acme/payments-api')).toEqual({ ok: true, value: expect.objectContaining({ id: 'r9' }) });
  });

  it('rejects a malformed name without calling the API', async () => {
    const { api, deps } = setup();
    expect(errorOf(await resolveRepo(deps, 'nope')).code).toBe('invalid_arguments');
    expect(api.calls).toHaveLength(0);
  });

  it('explains an unknown repo with the connected ones', async () => {
    const { api, deps } = setup();
    api.repos = [repo({ full_name: 'acme/a' })];
    const e = errorOf(await resolveRepo(deps, 'acme/zzz'));
    expect(e.code).toBe('repo_not_connected');
    expect(e.message).toBe(`repo acme/zzz is not connected in DevDigest; add it in the UI at ${WEB}`);
    expect(e.next).toContain('acme/a');
  });
});

describe('resolvePull', () => {
  it('returns a synced PR without syncing', async () => {
    const { api, deps } = setup();
    api.repos = [repo()];
    api.pulls = [pull()];
    const r = await resolvePull(deps, 'ACME/payments-api', 482, { sync: true });
    expect(r.ok).toBe(true);
    expect(api.methodsCalled()).toEqual(['lookupPull']);
  });

  it('syncs once and retries once when the PR is not synced', async () => {
    const { api, deps } = setup();
    api.repos = [repo()];
    api.pullsAfterSync = [pull()];
    const r = await resolvePull(deps, 'acme/payments-api', 482, { sync: true });
    expect(r.ok).toBe(true);
    expect(api.methodsCalled()).toEqual(['lookupPull', 'syncRepoPulls', 'lookupPull']);
    expect(api.calls[1]?.args[0]).toBe('repo-1');
  });

  it('gives pr_not_found when the PR is still missing after the sync', async () => {
    const { api, deps } = setup();
    api.repos = [repo()];
    const e = errorOf(await resolvePull(deps, 'acme/payments-api', 999, { sync: true }));
    expect(e.code).toBe('pr_not_found');
    expect(e.message).toContain('#999');
    expect(api.methodsCalled()).toEqual(['lookupPull', 'syncRepoPulls', 'lookupPull']);
  });

  it('does not sync without the sync option', async () => {
    const { api, deps } = setup();
    api.repos = [repo()];
    expect(errorOf(await resolvePull(deps, 'acme/payments-api', 999)).code).toBe('pr_not_found');
    expect(api.methodsCalled()).toEqual(['lookupPull']);
  });

  it('never syncs when the repo is not connected and lists connected repos', async () => {
    const { api, deps } = setup();
    api.repos = [];
    const e = errorOf(await resolvePull(deps, 'acme/payments-api', 1, { sync: true }));
    expect(e.code).toBe('repo_not_connected');
    expect(api.methodsCalled()).not.toContain('syncRepoPulls');
    expect(api.methodsCalled()).not.toContain('startReview');
  });

  it('reports a sync failure as an API error', async () => {
    const { api, deps } = setup();
    api.repos = [repo()];
    api.failures.syncRepoPulls = [new ApiFailure({ kind: 'http_error', route: 'GET /repos/:id/pulls', status: 502, apiMessage: 'GitHub down' })];
    const e = errorOf(await resolvePull(deps, 'acme/payments-api', 999, { sync: true }));
    expect(e.code).toBe('api_error');
    expect(e.message).toContain('GitHub down');
  });

  it('rejects a malformed repo name', async () => {
    const { deps } = setup();
    expect(errorOf(await resolvePull(deps, 'bad', 1)).code).toBe('invalid_arguments');
  });
});

describe('failureToOutcome', () => {
  const ctx: ErrorContext = { apiUrl: API, webUrl: WEB, repo: 'acme/x', pr: 3 };

  it('maps each failure kind to a distinct code', () => {
    const codes = (init: ConstructorParameters<typeof ApiFailure>[0], c = ctx) => failureToOutcome(new ApiFailure(init), c).code;
    expect(codes({ kind: 'unreachable', route: 'r' })).toBe('api_unreachable');
    expect(codes({ kind: 'timeout', route: 'r' })).toBe('request_timeout');
    expect(codes({ kind: 'aborted', route: 'r' })).toBe('request_cancelled');
    expect(codes({ kind: 'rate_limited', route: 'r', status: 429 })).toBe('rate_limited');
    expect(codes({ kind: 'bad_response', route: 'r' })).toBe('bad_response');
    expect(codes({ kind: 'http_error', route: 'r', status: 500 })).toBe('api_error');
    expect(codes({ kind: 'not_found', route: 'r', status: 404, reason: 'repo_not_connected' })).toBe('repo_not_connected');
    expect(codes({ kind: 'not_found', route: 'r', status: 404, reason: 'pr_not_synced' })).toBe('pr_not_found');
    expect(codes({ kind: 'not_found', route: 'r', status: 404 }, { ...ctx, runId: 'run-1' })).toBe('run_not_found');
    expect(codes({ kind: 'not_found', route: 'r', status: 404 })).toBe('api_error');
  });

  it('hides internals of unknown errors', () => {
    const o = errorOf({ ok: false, outcome: errorToOutcome(new Error('secret stack detail at /srv/x.js'), ctx) });
    expect(o.message).not.toContain('secret');
    expect(o.code).toBe('api_error');
  });
});
