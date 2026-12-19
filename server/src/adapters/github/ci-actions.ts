/**
 * github adapter for the export-to-CI module: repository checks, one-commit branch writes, pull
 * requests, workflow runs, result artifacts and secret status over Octokit REST.
 *
 * - Fail fast: Octokit retry and throttling are off, and every call runs under an `AbortSignal`
 *   deadline plus `withTimeout` (the signal cancels the request, `withTimeout` bounds a client
 *   that ignores it).
 * - Errors follow the module's GitHub failure dictionary: each becomes an `AppError` whose
 *   `details.reason` the use cases read. Messages are fixed texts: no token, header, request
 *   object or signed artifact URL ever reaches an error, a log line or a return value.
 * - The only branch written is the one the caller names; the adapter does not know the CI branch
 *   constant.
 *
 * Implements the ci module's `CiGitHub` port structurally (adapters do not import module code);
 * the composition root wires it.
 */
import { Octokit } from 'octokit';
import type { CiRepoInfo, CiSecretStatus } from '@devdigest/shared';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';

/** Default deadline of one GitHub call, in milliseconds. */
const DEFAULT_TIMEOUT_MS = 15_000;
/** Secrets listed per page. */
const SECRETS_PAGE_SIZE = 100;
/** Most pages of the secrets list that are read. */
const SECRETS_MAX_PAGES = 10;
/** Wait suggested when a rate limit carries no reset time, in milliseconds. */
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;

/** A pull request as the adapter returns it. */
export interface CiGitHubPull {
  number: number;
  url: string;
}

/** Metadata of one workflow run. */
export interface CiGitHubRunMeta {
  id: number;
  attempt: number;
  status: string;
  conclusion: string | null;
  event: string;
  path: string;
  headSha: string;
  headRepoId: number | null;
  repoId: number;
  pullNumbers: number[];
  displayTitle: string;
  htmlUrl: string;
  startedAt: string | null;
  createdAt: string;
}

/** Outcome of fetching a result artifact. */
export type CiGitHubArtifactFetch =
  | { kind: 'absent' }
  | { kind: 'expired' }
  | { kind: 'too_large' }
  | { kind: 'zip'; bytes: Uint8Array };

/** The gateway this adapter implements (structurally the ci module's `CiGitHub`). */
export interface CiGitHubGateway {
  getRepo(repo: string): Promise<CiRepoInfo>;
  getRepoById(githubRepoId: number): Promise<CiRepoInfo>;
  secretStatus(repo: string, secretName: string): Promise<CiSecretStatus>;
  branchHead(repo: string, branch: string): Promise<string | null>;
  fileExists(repo: string, path: string, ref: string): Promise<boolean>;
  commitToBranch(
    repo: string,
    input: {
      branch: string;
      parentSha: string;
      createBranch: boolean;
      message: string;
      files: { path: string; bytes: Uint8Array }[];
      deletePaths: string[];
    },
  ): Promise<{ commitSha: string; blobShas: Record<string, string> }>;
  findOpenPull(repo: string, branch: string): Promise<CiGitHubPull | null>;
  openPull(
    repo: string,
    input: { head: string; base: string; title: string; body: string },
  ): Promise<CiGitHubPull>;
  pullState(repo: string, pullNumber: number): Promise<'open' | 'closed'>;
  listWorkflowRuns(
    repo: string,
    workflowFile: string,
    input: { createdFrom: string; perPage: number },
  ): Promise<CiGitHubRunMeta[]>;
  fetchResultArtifact(
    repo: string,
    runId: number,
    input: { name: string; maxZipBytes: number },
  ): Promise<CiGitHubArtifactFetch>;
  blobShasAt(repo: string, ref: string, dirs: string[]): Promise<Map<string, string>>;
}

/** Construction options. */
export interface CreateCiGitHubOptions {
  /** Reads the GitHub token on every build, so a token saved in Settings applies at once. */
  token: () => Promise<string | undefined>;
  /** Deadline of each call, in milliseconds. */
  timeoutMs?: number;
  /** API origin override (tests point it at a loopback server). */
  baseUrl?: string;
}

/** What a failed call was doing, which decides how 403 and 404 are read. */
type CallKind = 'repo' | 'write' | 'other';

/**
 * @param headers Response headers of a failed call.
 * @param name Lower-case header name.
 * @returns The header value as a string, or undefined.
 */
function header(headers: unknown, name: string): string | undefined {
  if (typeof headers !== 'object' || headers === null) return undefined;
  const value = (headers as Record<string, unknown>)[name];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

/**
 * @param err A thrown Octokit error.
 * @returns The GitHub message of the response body, or an empty string.
 */
function bodyMessage(err: unknown): string {
  const data = (err as { response?: { data?: unknown } } | null)?.response?.data;
  const message = (data as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : '';
}

/**
 * Turns whatever a GitHub call threw into the dictionary error. The Octokit error itself is
 * never kept: it carries the request with its headers.
 *
 * @param err The thrown value.
 * @param kind What the call was doing.
 * @param timedOut True when the call deadline passed.
 * @returns The error to throw.
 */
export function mapGitHubError(err: unknown, kind: CallKind, timedOut: boolean): AppError {
  if (err instanceof AppError) return err;
  const status = (err as { status?: unknown } | null)?.status;
  if (timedOut || typeof status !== 'number') {
    return new ExternalServiceError('GitHub did not answer', { reason: 'unavailable', status: null });
  }
  const headers = (err as { response?: { headers?: unknown } } | null)?.response?.headers;
  const message = bodyMessage(err);
  if (isRateLimited(status, headers, message)) {
    return new ExternalServiceError('GitHub rate limit reached', {
      reason: 'rate_limited',
      retry_at: retryAt(headers),
    });
  }
  if (status >= 500) {
    return new ExternalServiceError('GitHub is unavailable', { reason: 'unavailable', status });
  }
  if (kind === 'write' && [403, 404, 422].includes(status) && /workflow/i.test(message)) {
    return new ValidationError('GitHub refused to write workflow files: the token needs the workflow scope', {
      reason: 'github_workflow_scope_missing',
    });
  }
  if (kind === 'repo' && (status === 404 || status === 403)) {
    return new NotFoundError('Repository not found or not accessible', { reason: 'repo_not_found' });
  }
  if (status === 404) return new NotFoundError('GitHub resource not found', { reason: 'not_found' });
  if (status === 401 || status === 403) {
    return new ExternalServiceError('GitHub refused the request', { reason: 'forbidden', status });
  }
  return new ExternalServiceError(`GitHub request failed (${status})`, { status });
}

/**
 * @param status HTTP status.
 * @param headers Response headers.
 * @param message GitHub message of the body.
 * @returns True for a primary or secondary rate limit.
 */
function isRateLimited(status: number, headers: unknown, message: string): boolean {
  if (status !== 403 && status !== 429) return false;
  if (header(headers, 'x-ratelimit-remaining') === '0') return true;
  if (header(headers, 'retry-after') !== undefined) return true;
  return /rate limit/i.test(message);
}

/**
 * @param headers Response headers of a rate-limited call.
 * @returns ISO time when the call may be retried.
 */
function retryAt(headers: unknown): string {
  const reset = Number(header(headers, 'x-ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) return new Date(reset * 1000).toISOString();
  const after = Number(header(headers, 'retry-after'));
  if (Number.isFinite(after) && after > 0) return new Date(Date.now() + after * 1000).toISOString();
  return new Date(Date.now() + DEFAULT_RATE_LIMIT_WAIT_MS).toISOString();
}

/**
 * @param repo `owner/name`.
 * @returns Owner and name.
 * @throws NotFoundError `repo_not_found` when the text is not `owner/name`.
 */
function splitRepo(repo: string): { owner: string; repo: string } {
  const [owner, name, ...rest] = repo.split('/');
  if (!owner || !name || rest.length > 0) {
    throw new NotFoundError('Repository not found or not accessible', { reason: 'repo_not_found' });
  }
  return { owner, repo: name };
}

/**
 * @param data A repository payload.
 * @returns The wizard's repository info.
 */
function repoInfo(data: {
  full_name: string;
  id: number;
  default_branch: string;
  private: boolean;
  permissions?: { push?: boolean };
}): CiRepoInfo {
  return {
    full_name: data.full_name,
    github_repo_id: data.id,
    default_branch: data.default_branch,
    private: data.private,
    can_push: data.permissions?.push === true,
  };
}

/**
 * Builds the CI GitHub gateway for the current token.
 *
 * @param options Token source, deadline and API origin.
 * @returns The gateway.
 * @throws ValidationError `github_token_missing` when no token is configured.
 */
export async function createCiGitHub(options: CreateCiGitHubOptions): Promise<CiGitHubGateway> {
  const token = await options.token();
  if (!token) {
    throw new ValidationError('GitHub token is not configured', { reason: 'github_token_missing' });
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const octokit = new Octokit({
    auth: token,
    ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
    retry: { enabled: false },
    throttle: { enabled: false, onRateLimit: () => false, onSecondaryRateLimit: () => false },
  });

  /**
   * Runs one call under the deadline and maps its failure.
   * @param kind What the call does.
   * @param work The call, given the abort signal.
   * @returns What the call returns.
   */
  async function call<T>(kind: CallKind, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      return await withTimeout(work(signal), timeoutMs);
    } catch (err) {
      throw mapGitHubError(err, kind, signal.aborted);
    }
  }

  return {
    getRepo: (repo) =>
      call('repo', async (signal) => {
        const { data } = await octokit.rest.repos.get({ ...splitRepo(repo), request: { signal } });
        return repoInfo(data);
      }),

    getRepoById: (githubRepoId) =>
      call('repo', async (signal) => {
        const { data } = await octokit.request('GET /repositories/{id}', {
          id: githubRepoId,
          request: { signal },
        });
        return repoInfo(data);
      }),

    secretStatus: (repo, secretName) =>
      call('other', async (signal) => {
        const target = splitRepo(repo);
        try {
          for (let page = 1; page <= SECRETS_MAX_PAGES; page += 1) {
            const { data } = await octokit.request('GET /repos/{owner}/{repo}/actions/secrets', {
              ...target,
              per_page: SECRETS_PAGE_SIZE,
              page,
              request: { signal },
            });
            if (data.secrets.some((s) => s.name === secretName)) return 'set' as const;
            if (data.secrets.length < SECRETS_PAGE_SIZE) return 'not_set' as const;
          }
          return 'unknown' as const;
        } catch (err) {
          const status = (err as { status?: unknown } | null)?.status;
          const limited = isRateLimited(
            typeof status === 'number' ? status : 0,
            (err as { response?: { headers?: unknown } } | null)?.response?.headers,
            bodyMessage(err),
          );
          if (!limited && (status === 403 || status === 404)) return 'unknown' as const;
          throw err;
        }
      }),

    branchHead: (repo, branch) =>
      call('other', async (signal) => {
        try {
          const { data } = await octokit.rest.git.getRef({
            ...splitRepo(repo),
            ref: `heads/${branch}`,
            request: { signal },
          });
          return data.object.sha;
        } catch (err) {
          if ((err as { status?: unknown } | null)?.status === 404) return null;
          throw err;
        }
      }),

    fileExists: (repo, path, ref) =>
      call('other', async (signal) => {
        try {
          const { data } = await octokit.rest.repos.getContent({
            ...splitRepo(repo),
            path,
            ref,
            request: { signal },
          });
          return !Array.isArray(data) && data.type === 'file';
        } catch (err) {
          if ((err as { status?: unknown } | null)?.status === 404) return false;
          throw err;
        }
      }),

    commitToBranch: (repo, input) =>
      call('write', async (signal) => {
        const target = splitRepo(repo);
        const request = { signal };
        const git = octokit.rest.git;

        const blobShas: Record<string, string> = {};
        for (const file of input.files) {
          const { data } = await git.createBlob({
            ...target,
            content: Buffer.from(file.bytes).toString('base64'),
            encoding: 'base64',
            request,
          });
          blobShas[file.path] = data.sha;
        }

        const parent = await git.getCommit({ ...target, commit_sha: input.parentSha, request });
        const tree = await git.createTree({
          ...target,
          base_tree: parent.data.tree.sha,
          tree: [
            ...input.files.map((file) => ({
              path: file.path,
              mode: '100644' as const,
              type: 'blob' as const,
              sha: blobShas[file.path] ?? null,
            })),
            ...input.deletePaths.map((path) => ({
              path,
              mode: '100644' as const,
              type: 'blob' as const,
              sha: null,
            })),
          ],
          request,
        });
        const commit = await git.createCommit({
          ...target,
          message: input.message,
          tree: tree.data.sha,
          parents: [input.parentSha],
          request,
        });

        if (input.createBranch) {
          await git.createRef({
            ...target,
            ref: `refs/heads/${input.branch}`,
            sha: commit.data.sha,
            request,
          });
        } else {
          await git.updateRef({
            ...target,
            ref: `heads/${input.branch}`,
            sha: commit.data.sha,
            force: false,
            request,
          });
        }
        return { commitSha: commit.data.sha, blobShas };
      }),

    findOpenPull: (repo, branch) =>
      call('other', async (signal) => {
        const target = splitRepo(repo);
        const { data } = await octokit.rest.pulls.list({
          ...target,
          state: 'open',
          head: `${target.owner}:${branch}`,
          per_page: 1,
          request: { signal },
        });
        const pull = data[0];
        return pull ? { number: pull.number, url: pull.html_url } : null;
      }),

    openPull: (repo, input) =>
      call('other', async (signal) => {
        const { data } = await octokit.rest.pulls.create({
          ...splitRepo(repo),
          head: input.head,
          base: input.base,
          title: input.title,
          body: input.body,
          request: { signal },
        });
        return { number: data.number, url: data.html_url };
      }),

    pullState: (repo, pullNumber) =>
      call('other', async (signal) => {
        const { data } = await octokit.rest.pulls.get({
          ...splitRepo(repo),
          pull_number: pullNumber,
          request: { signal },
        });
        return data.merged || data.state === 'closed' ? ('closed' as const) : ('open' as const);
      }),

    listWorkflowRuns: (repo, workflowFile, input) =>
      call('other', async (signal) => {
        const { data } = await octokit.rest.actions.listWorkflowRuns({
          ...splitRepo(repo),
          workflow_id: workflowFile,
          event: 'pull_request',
          created: `>=${input.createdFrom}`,
          per_page: input.perPage,
          request: { signal },
        });
        return data.workflow_runs.map((run) => ({
          id: run.id,
          attempt: run.run_attempt ?? 1,
          status: run.status ?? '',
          conclusion: run.conclusion ?? null,
          event: run.event,
          path: run.path,
          headSha: run.head_sha,
          headRepoId: run.head_repository?.id ?? null,
          repoId: run.repository.id,
          pullNumbers: (run.pull_requests ?? [])
            .filter((pull) => pull.base.repo.id === run.repository.id)
            .map((pull) => pull.number),
          displayTitle: run.display_title,
          htmlUrl: run.html_url,
          startedAt: run.run_started_at ?? null,
          createdAt: run.created_at,
        }));
      }),

    fetchResultArtifact: (repo, runId, input) =>
      call('other', async (signal) => {
        const target = splitRepo(repo);
        const { data } = await octokit.rest.actions.listWorkflowRunArtifacts({
          ...target,
          run_id: runId,
          name: input.name,
          request: { signal },
        });
        const matches = data.artifacts.filter((a) => a.name === input.name);
        if (matches.length === 0) return { kind: 'absent' as const };
        const live = matches.find((a) => !a.expired);
        if (!live) return { kind: 'expired' as const };
        if (live.size_in_bytes > input.maxZipBytes) return { kind: 'too_large' as const };
        const download = await octokit.rest.actions.downloadArtifact({
          ...target,
          artifact_id: live.id,
          archive_format: 'zip',
          request: { signal },
        });
        const bytes = new Uint8Array(download.data as ArrayBuffer);
        if (bytes.length > input.maxZipBytes) return { kind: 'too_large' as const };
        return { kind: 'zip' as const, bytes };
      }),

    blobShasAt: (repo, ref, dirs) =>
      call('other', async (signal) => {
        const target = splitRepo(repo);
        const shas = new Map<string, string>();
        for (const dir of dirs) {
          try {
            const { data } = await octokit.rest.repos.getContent({ ...target, path: dir, ref, request: { signal } });
            if (!Array.isArray(data)) continue;
            for (const entry of data) {
              if (entry.type === 'file') shas.set(entry.path, entry.sha);
            }
          } catch (err) {
            if ((err as { status?: unknown } | null)?.status === 404) continue;
            throw err;
          }
        }
        return shas;
      }),
  };
}
