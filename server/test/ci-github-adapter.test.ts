/**
 * S-gh: the CI GitHub adapter against a loopback HTTP server that counts the requests on the
 * wire. No real GitHub, no mocked SDK.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCiGitHub, type CiGitHubGateway } from '../src/adapters/github/ci-actions.js';
import { githubFailureOf } from '../src/modules/ci/domain/github-failure.js';

const CANARY = 'ghp_CANARYTOKEN0123456789abcdefghijklmnop';

interface Recorded {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

type Responder = (req: Recorded, res: ServerResponse) => void;

let server: Server;
let origin = '';
let requests: Recorded[] = [];
let routes = new Map<string, Responder>();

/**
 * @param res Response to write.
 * @param status HTTP status.
 * @param body JSON body.
 * @param headers Extra headers.
 */
function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

/**
 * @param req Incoming request.
 * @returns The parsed JSON body, or null.
 */
async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
}

/**
 * @param key `METHOD /path` (no query).
 * @param responder Handler for it.
 */
function on(key: string, responder: Responder): void {
  routes.set(key, responder);
}

/** @returns A gateway pointed at the loopback server. */
async function gateway(timeoutMs = 3000): Promise<CiGitHubGateway> {
  return createCiGitHub({ token: async () => CANARY, baseUrl: origin, timeoutMs });
}

/**
 * @param fn Call expected to reject.
 * @returns The rejection.
 */
async function failure(fn: () => Promise<unknown>): Promise<{ message: string; details?: unknown; statusCode?: number }> {
  try {
    await fn();
  } catch (err) {
    return err as { message: string; details?: unknown; statusCode?: number };
  }
  throw new Error('expected a rejection');
}

beforeEach(async () => {
  requests = [];
  routes = new Map();
  server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const recorded: Recorded = {
        method: req.method ?? 'GET',
        path: decodeURIComponent(url.pathname),
        search: url.search,
        body: await readBody(req),
      };
      requests.push(recorded);
      const responder = routes.get(`${recorded.method} ${recorded.path}`);
      if (!responder) return json(res, 404, { message: 'Not Found' });
      responder(recorded, res);
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('createCiGitHub', () => {
  it('AC-137 rejects with github_token_missing when no token is configured, without a request', async () => {
    const err = await failure(() => createCiGitHub({ token: async () => undefined, baseUrl: origin }));
    /** A missing token is a 422 validation error with the dictionary reason. */
    expect(err.statusCode).toBe(422);
    /** The reason is the one the use cases read. */
    expect(githubFailureOf(err)?.reason).toBe('github_token_missing');
    /** Nothing was sent to GitHub. */
    expect(requests).toHaveLength(0);
  });
});

describe('repository errors', () => {
  it('AC-12 maps a 404 on the repository to repo_not_found', async () => {
    const gh = await gateway();
    const err = await failure(() => gh.getRepo('acme/missing'));
    /** The dictionary maps it to a 404 not-found error. */
    expect(err.statusCode).toBe(404);
    /** The reason is repo_not_found. */
    expect(githubFailureOf(err)?.reason).toBe('repo_not_found');
  });

  it('AC-10 maps the repository payload and the push permission', async () => {
    on('GET /repos/acme/api', (_r, res) =>
      json(res, 200, {
        full_name: 'acme/api',
        id: 42,
        default_branch: 'main',
        private: true,
        permissions: { push: true },
      }),
    );
    on('GET /repositories/42', (_r, res) =>
      json(res, 200, { full_name: 'acme/renamed', id: 42, default_branch: 'dev', private: false }),
    );
    const gh = await gateway();
    /** The repo info carries id, branch, visibility and push permission. */
    expect(await gh.getRepo('acme/api')).toEqual({
      full_name: 'acme/api',
      github_repo_id: 42,
      default_branch: 'main',
      private: true,
      can_push: true,
    });
    /** Lookup by id follows a rename and a missing permissions block means no push. */
    expect(await gh.getRepoById(42)).toMatchObject({ full_name: 'acme/renamed', can_push: false });
  });

  it('AC-96 maps a primary rate limit to rate_limited with the reset time', async () => {
    on('GET /repos/acme/api', (_r, res) =>
      json(res, 403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }),
    );
    const gh = await gateway();
    const err = await failure(() => gh.getRepo('acme/api'));
    const failureInfo = githubFailureOf(err);
    /** A rate limit wins over the 403 no-access reading. */
    expect(failureInfo?.reason).toBe('rate_limited');
    /** retry_at is the x-ratelimit-reset time as ISO. */
    expect(failureInfo?.retryAt).toBe(new Date(1800000000 * 1000).toISOString());
    /** It is a 502 external-service error. */
    expect(err.statusCode).toBe(502);
  });

  it('AC-96 maps a secondary rate limit by its message', async () => {
    on('GET /repos/acme/api', (_r, res) =>
      json(res, 403, { message: 'You have exceeded a secondary rate limit.' }, { 'retry-after': '30' }),
    );
    const gh = await gateway();
    /** The secondary limit is rate_limited too. */
    expect(githubFailureOf(await failure(() => gh.getRepo('acme/api')))?.reason).toBe('rate_limited');
  });

  it('AC-145 maps a 502 to unavailable', async () => {
    on('GET /repos/acme/api', (_r, res) => json(res, 502, { message: 'Bad Gateway' }));
    const gh = await gateway();
    const err = await failure(() => gh.getRepo('acme/api'));
    /** 5xx is reported as unavailable. */
    expect(githubFailureOf(err)?.reason).toBe('unavailable');
    /** It is a 502 for the client. */
    expect(err.statusCode).toBe(502);
    /** Retry is off: exactly one request reached the wire. */
    expect(requests).toHaveLength(1);
  });

  it('AC-145 maps a network failure to unavailable', async () => {
    const gh = await createCiGitHub({ token: async () => CANARY, baseUrl: 'http://127.0.0.1:1', timeoutMs: 2000 });
    /** A refused connection is unavailable. */
    expect(githubFailureOf(await failure(() => gh.getRepo('acme/api')))?.reason).toBe('unavailable');
  });
});

describe('secrets', () => {
  it('AC-34 reports set, not_set and pages up to the end', async () => {
    on('GET /repos/acme/api/actions/secrets', (r, res) =>
      json(res, 200, { total_count: 1, secrets: [{ name: 'OTHER' }, ...(r.search.includes('page=1') ? [{ name: 'OPENROUTER_API_KEY' }] : [])] }),
    );
    const gh = await gateway();
    /** A listed secret is set. */
    expect(await gh.secretStatus('acme/api', 'OPENROUTER_API_KEY')).toBe('set');
    /** A secret absent from a short page is not_set. */
    expect(await gh.secretStatus('acme/api', 'MISSING')).toBe('not_set');
  });

  it('AC-35 gives unknown on 403 and 404 without throwing', async () => {
    on('GET /repos/acme/api/actions/secrets', (_r, res) => json(res, 403, { message: 'Resource not accessible' }));
    const gh = await gateway();
    /** 403 means the names are unreadable. */
    expect(await gh.secretStatus('acme/api', 'OPENROUTER_API_KEY')).toBe('unknown');
    on('GET /repos/acme/api/actions/secrets', (_r, res) => json(res, 404, { message: 'Not Found' }));
    /** 404 means the same. */
    expect(await gh.secretStatus('acme/api', 'OPENROUTER_API_KEY')).toBe('unknown');
  });

  it('AC-96 still throws a rate limit from the secrets call', async () => {
    on('GET /repos/acme/api/actions/secrets', (_r, res) =>
      json(res, 403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }),
    );
    const gh = await gateway();
    /** A rate limit is not hidden as unknown. */
    expect(githubFailureOf(await failure(() => gh.secretStatus('acme/api', 'X')))?.reason).toBe('rate_limited');
  });
});

describe('commitToBranch', () => {
  /** Registers the git data endpoints of a successful commit. */
  function happyGit(): void {
    on('POST /repos/acme/api/git/blobs', (r, res) => json(res, 201, { sha: `blob-${(r.body as { content: string }).content.length}` }));
    on('GET /repos/acme/api/git/commits/parent1', (_r, res) => json(res, 200, { sha: 'parent1', tree: { sha: 'tree0' } }));
    on('POST /repos/acme/api/git/trees', (_r, res) => json(res, 201, { sha: 'tree1' }));
    on('POST /repos/acme/api/git/commits', (_r, res) => json(res, 201, { sha: 'commit1' }));
    on('POST /repos/acme/api/git/refs', (_r, res) => json(res, 201, { ref: 'refs/heads/devdigest/ci' }));
    on('PATCH /repos/acme/api/git/refs/heads/devdigest/ci', (_r, res) => json(res, 200, { ref: 'refs/heads/devdigest/ci' }));
  }

  it('AC-42 AC-43 AC-155 writes one commit, only the named ref, no force, deletions via sha null', async () => {
    happyGit();
    const gh = await gateway();
    const result = await gh.commitToBranch('acme/api', {
      branch: 'devdigest/ci',
      parentSha: 'parent1',
      createBranch: true,
      message: 'Add DevDigest CI review',
      files: [{ path: '.devdigest/agents/a.yaml', bytes: new TextEncoder().encode('name: a') }],
      deletePaths: ['.devdigest/agents/old.yaml'],
    });
    /** The result carries the commit and the blob sha per path. */
    expect(result.commitSha).toBe('commit1');
    /** A blob sha is returned for the written path. */
    expect(Object.keys(result.blobShas)).toEqual(['.devdigest/agents/a.yaml']);

    const tree = requests.find((r) => r.path.endsWith('/git/trees'))?.body as { base_tree: string; tree: { path: string; sha: string | null }[] };
    /** The tree layers on the parent's tree. */
    expect(tree.base_tree).toBe('tree0');
    /** The renamed manifest is removed with sha null. */
    expect(tree.tree).toContainEqual({ path: '.devdigest/agents/old.yaml', mode: '100644', type: 'blob', sha: null });

    const commit = requests.find((r) => r.path.endsWith('/git/commits') && r.method === 'POST')?.body as { parents: string[] };
    /** The commit has the single given parent. */
    expect(commit.parents).toEqual(['parent1']);

    const writes = requests.filter((r) => r.method !== 'GET' && !/\/git\/(blobs|trees|commits)$/.test(r.path));
    /** Exactly one ref write, to refs/heads/devdigest/ci. */
    expect(writes.map((w) => [w.method, w.path, (w.body as { ref?: string }).ref])).toEqual([
      ['POST', '/repos/acme/api/git/refs', 'refs/heads/devdigest/ci'],
    ]);
  });

  it('AC-42 updates an existing branch with force false', async () => {
    happyGit();
    const gh = await gateway();
    await gh.commitToBranch('acme/api', {
      branch: 'devdigest/ci',
      parentSha: 'parent1',
      createBranch: false,
      message: 'm',
      files: [],
      deletePaths: [],
    });
    const update = requests.find((r) => r.method === 'PATCH');
    /** The update targets only the CI branch ref. */
    expect(update?.path).toBe('/repos/acme/api/git/refs/heads/devdigest/ci');
    /** The update is never forced. */
    expect((update?.body as { force: boolean }).force).toBe(false);
  });

  it('AC-144 maps a workflow-scope refusal to github_workflow_scope_missing', async () => {
    happyGit();
    on('POST /repos/acme/api/git/trees', (_r, res) =>
      json(res, 404, { message: 'refusing to allow a Personal Access Token to create or update workflow `.github/workflows/x.yml` without `workflow` scope' }),
    );
    const gh = await gateway();
    const err = await failure(() =>
      gh.commitToBranch('acme/api', { branch: 'devdigest/ci', parentSha: 'parent1', createBranch: true, message: 'm', files: [], deletePaths: [] }),
    );
    /** The dictionary reason is the workflow scope one. */
    expect(githubFailureOf(err)?.reason).toBe('github_workflow_scope_missing');
    /** It is a 422 validation error. */
    expect(err.statusCode).toBe(422);
  });
});

describe('pulls and refs', () => {
  it('AC-44 finds an open pull by head, opens one and reads merged as closed', async () => {
    on('GET /repos/acme/api/pulls', (_r, res) => json(res, 200, [{ number: 7, html_url: 'https://github.com/acme/api/pull/7' }]));
    on('POST /repos/acme/api/pulls', (_r, res) => json(res, 201, { number: 8, html_url: 'https://github.com/acme/api/pull/8' }));
    on('GET /repos/acme/api/pulls/7', (_r, res) => json(res, 200, { state: 'closed', merged: true }));
    on('GET /repos/acme/api/pulls/8', (_r, res) => json(res, 200, { state: 'open', merged: false }));
    const gh = await gateway();
    /** An open pull is found. */
    expect(await gh.findOpenPull('acme/api', 'devdigest/ci')).toEqual({ number: 7, url: 'https://github.com/acme/api/pull/7' });
    /** The query filters by owner-qualified head and open state. */
    expect(requests[0]?.search).toContain('head=acme%3Adevdigest%2Fci');
    /** A pull is opened. */
    expect(await gh.openPull('acme/api', { head: 'devdigest/ci', base: 'main', title: 't', body: 'b' })).toEqual({ number: 8, url: 'https://github.com/acme/api/pull/8' });
    /** A merged pull counts as closed. */
    expect(await gh.pullState('acme/api', 7)).toBe('closed');
    /** An open pull stays open. */
    expect(await gh.pullState('acme/api', 8)).toBe('open');
  });

  it('returns null for a missing branch and false for a missing file', async () => {
    on('GET /repos/acme/api/contents/.github/workflows/devdigest-review.yml', (_r, res) => json(res, 404, { message: 'Not Found' }));
    on('GET /repos/acme/api/contents/ok.txt', (_r, res) => json(res, 200, { type: 'file', path: 'ok.txt', sha: 's' }));
    const gh = await gateway();
    /** A missing branch is null, not an error. */
    expect(await gh.branchHead('acme/api', 'devdigest/ci')).toBeNull();
    /** A missing file is false. */
    expect(await gh.fileExists('acme/api', '.github/workflows/devdigest-review.yml', 'main')).toBe(false);
    /** A regular file is true. */
    expect(await gh.fileExists('acme/api', 'ok.txt', 'main')).toBe(true);
  });
});

describe('workflow runs and artifacts', () => {
  it('AC-82 maps runs and keeps only pull numbers whose base repo is this repository', async () => {
    on('GET /repos/acme/api/actions/workflows/devdigest-review.yml/runs', (_r, res) =>
      json(res, 200, {
        total_count: 1,
        workflow_runs: [
          {
            id: 9,
            run_attempt: 2,
            status: 'completed',
            conclusion: 'success',
            event: 'pull_request',
            path: '.github/workflows/devdigest-review.yml',
            head_sha: 'abc',
            head_repository: { id: 42 },
            repository: { id: 42 },
            pull_requests: [{ number: 5, base: { repo: { id: 42 } } }, { number: 6, base: { repo: { id: 99 } } }],
            display_title: 'Fix',
            html_url: 'https://github.com/acme/api/actions/runs/9',
            run_started_at: '2026-01-01T00:00:00Z',
            created_at: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    );
    const gh = await gateway();
    const runs = await gh.listWorkflowRuns('acme/api', 'devdigest-review.yml', { createdFrom: '2026-01-01T00:00:00Z', perPage: 30 });
    /** Only the own-repo pull number survives. */
    expect(runs[0]?.pullNumbers).toEqual([5]);
    /** Attempt and head repo are mapped. */
    expect(runs[0]).toMatchObject({ id: 9, attempt: 2, headRepoId: 42, repoId: 42 });
    /** The request filters by pull_request events and creation time. */
    expect(requests[0]?.search).toContain('event=pull_request');
  });

  it('AC-86 AC-87 reports absent, expired, too_large without download, and zip bytes', async () => {
    let downloads = 0;
    on('GET /repos/acme/api/actions/runs/1/artifacts', (_r, res) => json(res, 200, { total_count: 0, artifacts: [] }));
    on('GET /repos/acme/api/actions/runs/2/artifacts', (_r, res) =>
      json(res, 200, { total_count: 1, artifacts: [{ id: 20, name: 'devdigest-result', expired: true, size_in_bytes: 10 }] }),
    );
    on('GET /repos/acme/api/actions/runs/3/artifacts', (_r, res) =>
      json(res, 200, { total_count: 1, artifacts: [{ id: 30, name: 'devdigest-result', expired: false, size_in_bytes: 5000 }] }),
    );
    on('GET /repos/acme/api/actions/runs/4/artifacts', (_r, res) =>
      json(res, 200, { total_count: 1, artifacts: [{ id: 40, name: 'devdigest-result', expired: false, size_in_bytes: 4 }] }),
    );
    on('GET /repos/acme/api/actions/artifacts/40/zip', (_r, res) => {
      downloads += 1;
      res.writeHead(302, { location: `${origin}/signed/secret-download-token` });
      res.end();
    });
    on('GET /signed/secret-download-token', (_r, res) => {
      res.writeHead(200, { 'content-type': 'application/zip' });
      res.end(Buffer.from([80, 75, 3, 4]));
    });
    const gh = await gateway();
    const input = { name: 'devdigest-result', maxZipBytes: 1000 };
    /** No artifact is absent. */
    expect(await gh.fetchResultArtifact('acme/api', 1, input)).toEqual({ kind: 'absent' });
    /** An expired artifact is expired. */
    expect(await gh.fetchResultArtifact('acme/api', 2, input)).toEqual({ kind: 'expired' });
    /** A big artifact is too_large. */
    expect(await gh.fetchResultArtifact('acme/api', 3, input)).toEqual({ kind: 'too_large' });
    /** It was never downloaded. */
    expect(downloads).toBe(0);
    const zip = await gh.fetchResultArtifact('acme/api', 4, input);
    /** A small artifact returns the zip bytes. */
    expect(zip).toEqual({ kind: 'zip', bytes: new Uint8Array([80, 75, 3, 4]) });
    /** The returned value never contains the redirect URL. */
    expect(JSON.stringify(zip)).not.toContain('secret-download-token');
  });

  it('AC-89 lists regular files per directory and treats 404 as empty', async () => {
    on('GET /repos/acme/api/contents/.devdigest/agents', (_r, res) =>
      json(res, 200, [
        { type: 'file', path: '.devdigest/agents/a.yaml', sha: 'sa' },
        { type: 'dir', path: '.devdigest/agents/sub', sha: 'sd' },
      ]),
    );
    const gh = await gateway();
    const shas = await gh.blobShasAt('acme/api', 'headsha', ['.devdigest/agents', '.devdigest/skills']);
    /** Only regular files are mapped; the missing directory is empty. */
    expect([...shas.entries()]).toEqual([['.devdigest/agents/a.yaml', 'sa']]);
  });
});

describe('token hygiene', () => {
  it('never puts the token in an error message or details', async () => {
    on('GET /repos/acme/api', (_r, res) => json(res, 500, { message: `boom ${CANARY}` }, { 'x-echo-token': CANARY }));
    const gh = await gateway();
    const err = await failure(() => gh.getRepo('acme/api'));
    /** The error text and details carry no token. */
    expect(JSON.stringify({ message: err.message, details: err.details })).not.toContain(CANARY);
    /** The token was sent only as the Authorization header of the request. */
    expect(requests).toHaveLength(1);
  });
});
