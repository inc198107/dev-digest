import { describe, it, expect } from 'vitest';
import { NotFoundError } from '../src/platform/errors.js';
import { PullLookupService } from '../src/modules/pulls/service.js';
import type { LookupPull, LookupRepo, PullLookupStore } from '../src/modules/pulls/ports.js';

/**
 * PR lookup use case against an in-memory fake of its own port: no Postgres, no Container.
 * The real store is covered by pulls-lookup.it.test.ts.
 */

const WS = 'ws-1';
const REPO: LookupRepo = { id: 'repo-1', fullName: 'Acme/Payments-API' };
const PULL: LookupPull = {
  id: 'pr-1',
  number: 482,
  title: 'Add refunds',
  status: 'open',
  headSha: 'abc123',
  updatedAt: null,
};

/** Store keyed like the real one: workspace-scoped, repo matched by lower-cased full name. */
class FakeStore implements PullLookupStore {
  repoQueries: string[] = [];
  async findRepoByFullName(workspaceId: string, fullNameLower: string): Promise<LookupRepo | null> {
    this.repoQueries.push(fullNameLower);
    return workspaceId === WS && REPO.fullName.toLowerCase() === fullNameLower ? REPO : null;
  }
  async findPullByNumber(workspaceId: string, repoId: string, number: number): Promise<LookupPull | null> {
    return workspaceId === WS && repoId === REPO.id && number === PULL.number ? PULL : null;
  }
}

/** Runs the lookup and returns the thrown NotFoundError. */
async function notFound(service: PullLookupService, repo: string, number: number): Promise<NotFoundError> {
  const err = await service.lookup(WS, repo, number).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(NotFoundError);
  return err as NotFoundError;
}

describe('PullLookupService', () => {
  it('maps a synced PR to the result', async () => {
    const service = new PullLookupService({ store: new FakeStore() });
    expect(await service.lookup(WS, 'Acme/Payments-API', 482)).toEqual({
      repo_id: 'repo-1',
      repo_full_name: 'Acme/Payments-API',
      pr_id: 'pr-1',
      number: 482,
      title: 'Add refunds',
      status: 'open',
      head_sha: 'abc123',
      updated_at: null,
    });
  });

  it('compares the repo name case-insensitively and returns the stored casing', async () => {
    const store = new FakeStore();
    const result = await new PullLookupService({ store }).lookup(WS, 'ACME/payments-api', 482);
    expect(store.repoQueries).toEqual(['acme/payments-api']);
    expect(result.repo_full_name).toBe('Acme/Payments-API');
  });

  it('reports repo_not_connected for an unknown repo', async () => {
    const err = await notFound(new PullLookupService({ store: new FakeStore() }), 'nope/nope', 1);
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('not_found');
    expect(err.details).toEqual({ reason: 'repo_not_connected' });
  });

  it('reports pr_not_synced with the repo id for a connected repo', async () => {
    const err = await notFound(new PullLookupService({ store: new FakeStore() }), 'acme/payments-api', 999);
    expect(err.details).toEqual({ reason: 'pr_not_synced', repo_id: 'repo-1' });
  });

  it('does not see another workspace', async () => {
    const service = new PullLookupService({ store: new FakeStore() });
    const err = await service.lookup('ws-2', 'acme/payments-api', 482).catch((e: unknown) => e);
    expect((err as NotFoundError).details).toEqual({ reason: 'repo_not_connected' });
  });
});
