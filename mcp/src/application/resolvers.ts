import * as messages from '../domain/messages.js';
import { type Result, bad, good } from '../domain/outcome.js';
import { parseRepoRef, sameRepoName } from '../domain/repo-ref.js';
import { type ErrorContext, attempt, errorToOutcome } from './api-errors.js';
import { ApiFailure, type AgentView, type DevDigestApi, type PullLookupView, type RepoView } from './ports.js';

/** What every resolver needs. */
export interface ResolverDeps {
  readonly api: DevDigestApi;
  readonly apiUrl: string;
  readonly webUrl: string;
}

/** Options shared by the resolvers. */
export interface ResolveOptions {
  readonly signal?: AbortSignal;
}

/** Options of {@link resolveAgentByName}. */
export interface ResolveAgentOptions extends ResolveOptions {
  /** Reject disabled agents with `agent_disabled` (default true). */
  readonly requireEnabled?: boolean;
}

/** Options of {@link resolvePull}. */
export interface ResolvePullOptions extends ResolveOptions {
  /**
   * When the PR is not synced yet, call `GET /repos/:id/pulls` once to sync and look up again
   * (D4, `run_agent_on_pr` only; read tools leave it off to stay side-effect free).
   */
  readonly sync?: boolean;
}

/**
 * Builds the `owner/name` format error.
 * @param input The raw value.
 * @returns the error outcome
 */
function badRepoFormat(input: string): ReturnType<typeof messages.invalidArguments> {
  return messages.invalidArguments(
    `repo must look like owner/name, got '${input.slice(0, 80)}'`,
    'repo="acme/payments-api"',
  );
}

/**
 * Finds an agent by name, ignoring case and surrounding spaces.
 * @param deps Collaborators.
 * @param name Name given by the model.
 * @param options Abort signal and the disabled-agent policy.
 * @returns the agent, or the `agent_not_found` / `agent_disabled` / API error outcome
 */
export async function resolveAgentByName(
  deps: ResolverDeps,
  name: string,
  options: ResolveAgentOptions = {},
): Promise<Result<AgentView>> {
  const ctx: ErrorContext = { apiUrl: deps.apiUrl, webUrl: deps.webUrl };
  const listed = await attempt(() => deps.api.listAgents(callOptions(options)), ctx);
  if (!listed.ok) return listed;
  const wanted = name.trim().toLowerCase();
  const agent = listed.value.find((a) => a.name.trim().toLowerCase() === wanted);
  if (!agent) {
    const available = listed.value
      .filter((a) => a.enabled)
      .map((a) => a.name)
      .sort((a, b) => a.localeCompare(b));
    return bad(messages.agentNotFound(name, available));
  }
  if (options.requireEnabled !== false && !agent.enabled) return bad(messages.agentDisabled(agent.name, deps.webUrl));
  return good(agent);
}

/**
 * Finds a connected repo by `owner/name`, ignoring case (A10).
 * @param deps Collaborators.
 * @param repo `owner/name` given by the model.
 * @param options Abort signal.
 * @returns the repo, or `invalid_arguments` / `repo_not_connected` / API error outcome
 */
export async function resolveRepo(
  deps: ResolverDeps,
  repo: string,
  options: ResolveOptions = {},
): Promise<Result<RepoView>> {
  const ref = parseRepoRef(repo);
  if (!ref) return bad(badRepoFormat(repo));
  const ctx: ErrorContext = { apiUrl: deps.apiUrl, webUrl: deps.webUrl, repo: ref.fullName };
  const listed = await attempt(() => deps.api.listRepos(callOptions(options)), ctx);
  if (!listed.ok) return listed;
  const found = listed.value.find((r) => sameRepoName(r.full_name, ref.fullName));
  if (found) return good(found);
  return bad(messages.repoNotConnected(ref.fullName, deps.webUrl, listed.value.map((r) => r.full_name)));
}

/**
 * Finds a PR by repo and number through `GET /pulls/lookup`. With `sync`, a PR that is not
 * imported yet triggers one sync of the repo's PR list and exactly one more lookup.
 * @param deps Collaborators.
 * @param repo `owner/name` given by the model.
 * @param number PR number.
 * @param options `sync` and abort signal.
 * @returns the PR, or `invalid_arguments` / `repo_not_connected` / `pr_not_found` / API error outcome
 */
export async function resolvePull(
  deps: ResolverDeps,
  repo: string,
  number: number,
  options: ResolvePullOptions = {},
): Promise<Result<PullLookupView>> {
  const ref = parseRepoRef(repo);
  if (!ref) return bad(badRepoFormat(repo));
  const ctx: ErrorContext = { apiUrl: deps.apiUrl, webUrl: deps.webUrl, repo: ref.fullName, pr: number };

  const first = await lookup(deps, ref.fullName, number, options);
  if (first.found) return good(first.value);
  if (first.failure.kind !== 'not_found' || first.failure.reason !== 'pr_not_synced' || !options.sync) {
    return bad(await explain(deps, first.failure, ctx, options));
  }

  const repoId = first.failure.repoId;
  if (repoId === undefined) return bad(messages.prNotFound(ref.fullName, number, deps.webUrl));
  const synced = await attempt(() => deps.api.syncRepoPulls(repoId, callOptions(options)), ctx);
  if (!synced.ok) return synced;

  const second = await lookup(deps, ref.fullName, number, options);
  if (second.found) return good(second.value);
  return bad(await explain(deps, second.failure, ctx, options));
}

type LookupOutcome =
  | { readonly found: true; readonly value: PullLookupView }
  | { readonly found: false; readonly failure: ApiFailure };

/**
 * One lookup call, separating API failures from the value.
 * @param deps Collaborators.
 * @param repo Full name.
 * @param number PR number.
 * @param options Abort signal.
 * @returns the PR or the failure
 */
async function lookup(
  deps: ResolverDeps,
  repo: string,
  number: number,
  options: ResolveOptions,
): Promise<LookupOutcome> {
  try {
    return { found: true, value: await deps.api.lookupPull(repo, number, callOptions(options)) };
  } catch (error) {
    if (error instanceof ApiFailure) return { found: false, failure: error };
    return { found: false, failure: new ApiFailure({ kind: 'http_error', route: 'GET /pulls/lookup', status: 500 }) };
  }
}

/**
 * Words a lookup failure; for an unknown repo it adds the connected repos as alternatives.
 * @param deps Collaborators.
 * @param failure The failure.
 * @param ctx Wording context.
 * @param options Abort signal.
 * @returns the error outcome
 */
async function explain(
  deps: ResolverDeps,
  failure: ApiFailure,
  ctx: ErrorContext,
  options: ResolveOptions,
): Promise<ReturnType<typeof errorToOutcome>> {
  if (failure.kind === 'not_found' && failure.reason === 'repo_not_connected') {
    let connected: string[] = [];
    try {
      connected = (await deps.api.listRepos(callOptions(options))).map((r) => r.full_name);
    } catch {
      connected = [];
    }
    return errorToOutcome(failure, { ...ctx, connectedRepos: connected });
  }
  return errorToOutcome(failure, ctx);
}

/**
 * Converts resolver options to port call options.
 * @param options Resolver options.
 * @returns call options
 */
function callOptions(options: ResolveOptions): { signal?: AbortSignal } {
  return options.signal ? { signal: options.signal } : {};
}
