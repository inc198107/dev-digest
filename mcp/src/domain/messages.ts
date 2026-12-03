import { type ErrorOutcome, type OkOutcome, fail, ok } from './outcome.js';
import { joinNames, oneLine, truncate } from './trim.js';

/** Most agent names listed in an "agent not found" message. */
export const MAX_LISTED_AGENTS = 20;
/** Most connected repos listed in a "repo not connected" hint. */
export const MAX_LISTED_REPOS = 10;
/** Longest API error message copied into a tool error (the only API text ever echoed). */
export const MAX_API_MESSAGE_CHARS = 200;

/**
 * The API is not reachable (D1 wording).
 * @param apiUrl API base URL.
 * @returns the error outcome
 */
export function apiUnreachable(apiUrl: string): ErrorOutcome {
  return fail(
    'api_unreachable',
    `DevDigest API not reachable at ${apiUrl}; start it with ./scripts/dev.sh`,
    'Start the API with ./scripts/dev.sh (Postgres + API + web), then call this tool again.',
  );
}

/**
 * The repo is not connected in DevDigest (D4 wording; never auto-connected).
 * @param repo `owner/name` as requested.
 * @param webUrl Web UI base URL.
 * @param connected Full names of the connected repos, to show as alternatives.
 * @returns the error outcome
 */
export function repoNotConnected(repo: string, webUrl: string, connected: readonly string[] = []): ErrorOutcome {
  const next =
    connected.length > 0
      ? `Connected repos: ${joinNames(connected, MAX_LISTED_REPOS)}. Use one of them, or add ${repo} in the UI and call this tool again.`
      : `No repos are connected yet. Add ${repo} in the UI at ${webUrl}, then call this tool again.`;
  return fail('repo_not_connected', `repo ${repo} is not connected in DevDigest; add it in the UI at ${webUrl}`, next);
}

/**
 * The PR does not exist on the connected repo (or could not be synced).
 * @param repo `owner/name`.
 * @param pr PR number.
 * @param webUrl Web UI base URL.
 * @returns the error outcome
 */
export function prNotFound(repo: string, pr: number, webUrl: string): ErrorOutcome {
  return fail(
    'pr_not_found',
    `PR #${pr} was not found in ${repo} (it is not synced into DevDigest and could not be fetched from GitHub)`,
    `Check the PR number, or open the repo's pull request list in the DevDigest UI at ${webUrl} to sync it, then call this tool again.`,
  );
}

/**
 * No agent has that name.
 * @param name Requested name.
 * @param available Names of the agents the caller can use.
 * @returns the error outcome
 */
export function agentNotFound(name: string, available: readonly string[]): ErrorOutcome {
  const list = available.length > 0 ? joinNames(available, MAX_LISTED_AGENTS) : 'none';
  return fail(
    'agent_not_found',
    `Agent '${truncate(oneLine(name), 80)}' not found. Call list_agents (available: ${list})`,
    'Call list_agents and pass one of the agent names exactly as listed.',
  );
}

/**
 * The agent exists but is switched off.
 * @param name Agent name.
 * @param webUrl Web UI base URL.
 * @returns the error outcome
 */
export function agentDisabled(name: string, webUrl: string): ErrorOutcome {
  return fail(
    'agent_disabled',
    `Agent '${truncate(oneLine(name), 80)}' is disabled`,
    `Enable it on the Agents page of the DevDigest UI at ${webUrl}, or pick another enabled agent from list_agents.`,
  );
}

/**
 * The API answered HTTP 429 (A13: recognised by status).
 * @returns the error outcome
 */
export function rateLimited(): ErrorOutcome {
  return fail(
    'rate_limited',
    'DevDigest API rate limit reached (HTTP 429)',
    'Wait about a minute and call this tool again; review starts are limited to 10 per minute.',
  );
}

/**
 * The review run ended with an error.
 * @param runId Run id.
 * @param reason Error text stored on the run, if any.
 * @returns the error outcome
 */
export function runFailed(runId: string, reason: string | null | undefined): ErrorOutcome {
  const why = reason ? truncate(oneLine(reason), MAX_API_MESSAGE_CHARS) : 'no reason recorded';
  return fail(
    'run_failed',
    `Review run ${runId} failed: ${why}`,
    'Check the agent model and its provider key in DevDigest Settings (reviews need OPENROUTER_API_KEY), then call run_agent_on_pr again.',
  );
}

/**
 * The review run was cancelled.
 * @param runId Run id.
 * @returns the error outcome
 */
export function runCancelled(runId: string): ErrorOutcome {
  return fail(
    'run_cancelled',
    `Review run ${runId} was cancelled`,
    'Call run_agent_on_pr again to start a new review if you still need one.',
  );
}

/**
 * No run with that id in the workspace.
 * @param runId Run id as given.
 * @returns the error outcome
 */
export function runNotFound(runId: string): ErrorOutcome {
  return fail(
    'run_not_found',
    `Run ${runId} not found`,
    'Use get_findings with repo+pr, or start one with run_agent_on_pr.',
  );
}

/**
 * The PR has no finished review (for the requested agent).
 * @param repo `owner/name`.
 * @param pr PR number.
 * @param agent Requested agent filter, if any.
 * @param reviewedBy Names of agents that did review the PR.
 * @returns the error outcome
 */
export function noReview(repo: string, pr: number, agent?: string, reviewedBy: readonly string[] = []): ErrorOutcome {
  const who = agent ? ` by agent '${truncate(oneLine(agent), 80)}'` : '';
  const others = agent && reviewedBy.length > 0 ? `; reviewed by: ${joinNames(reviewedBy, MAX_LISTED_AGENTS)}` : '';
  return fail(
    'no_review',
    `No finished review of ${repo} PR #${pr}${who} yet${others}`,
    `Call run_agent_on_pr(repo="${repo}", pr=${pr}, agent=<name from list_agents>) to create one.`,
  );
}

/**
 * The arguments are inconsistent in a way the input schema cannot express (A27).
 * @param problem What is wrong.
 * @param example A correct call.
 * @returns the error outcome
 */
export function invalidArguments(problem: string, example: string): ErrorOutcome {
  return fail('invalid_arguments', problem, `Call it like this: ${example}`);
}

/**
 * Stub answer of `get_blast_radius` (D4, R14).
 * @returns the error outcome
 */
export function notImplemented(): ErrorOutcome {
  return fail(
    'not_implemented',
    'get_blast_radius is not implemented yet. Planned milestone: M4 Blast Radius (repo-intel getBlastRadius(repoId, files), not wired yet).',
    'Use get_findings for review results.',
  );
}

/**
 * The API returned an HTTP error other than the specific ones above.
 * @param status HTTP status code.
 * @param apiMessage `error.message` from the envelope, if any; truncated here.
 * @returns the error outcome
 */
export function apiError(status: number, apiMessage?: string): ErrorOutcome {
  const detail = apiMessage ? `: ${truncate(oneLine(apiMessage), MAX_API_MESSAGE_CHARS)}` : '';
  return fail(
    'api_error',
    `DevDigest API error (HTTP ${status})${detail}`,
    status >= 500
      ? 'Retry in a moment; if it keeps failing, check the API logs (./scripts/dev.sh output).'
      : 'Check the arguments and call this tool again.',
  );
}

/**
 * The API did not answer within the time budget of the request.
 * @param apiUrl API base URL.
 * @returns the error outcome
 */
export function requestTimeout(apiUrl: string): ErrorOutcome {
  return fail(
    'request_timeout',
    `DevDigest API at ${apiUrl} did not answer in time`,
    'Check that the API is healthy (./scripts/dev.sh), then call this tool again.',
  );
}

/**
 * The caller cancelled the tool call while a request was in flight.
 * @returns the error outcome
 */
export function requestCancelled(): ErrorOutcome {
  return fail(
    'request_cancelled',
    'The call was cancelled before the API answered',
    'Call the tool again if you still need the result; a started review keeps running in DevDigest (use get_findings).',
  );
}

/**
 * The API answered with a body this server does not understand.
 * @param route Route label such as `GET /agents` (no ids, no body text).
 * @returns the error outcome
 */
export function badResponse(route: string): ErrorOutcome {
  return fail(
    'bad_response',
    `DevDigest API returned an unexpected response for ${route}`,
    'The API and the MCP server may be out of sync; update both to the same version and retry.',
  );
}

/**
 * A review is still running: not an error (D4). The caller polls with `get_findings`.
 * @param runId Run id.
 * @param headline Trusted sentence; defaults to a generic one.
 * @returns the ok outcome
 */
export function runStillRunning(runId: string, headline = 'The review is still running.'): OkOutcome {
  const next = 'call get_findings with run_id';
  return ok(headline, { status: 'running', run_id: runId, next }, next);
}
