import type { CiRun } from "@devdigest/shared";

/** Status filter values (mirror of the shared enum, kept local: values are not imported from shared). */
export const STATUS_FILTERS = ["running", "completed", "failed", "unverified"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** Time range presets (mirror of the shared enum). */
export const RANGES = ["24h", "7d", "30d", "all"] as const;
export type Range = (typeof RANGES)[number];

/** Range used when the URL has none or an unknown one. */
export const DEFAULT_RANGE: Range = "7d";

/** Route of the CI Runs page. */
export const CI_RUNS_PATH = "/ci-runs";

/** Where the user sets up CI for an agent. */
export const AGENTS_HREF = "/agents";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Filters read from the URL. */
export interface RunsFilters {
  agent: string | null;
  repo: string | null;
  status: StatusFilter | null;
  range: Range;
}

/**
 * Parses the URL search params into validated filters; unknown values fall back to defaults.
 * @param params Anything with `get`, such as URLSearchParams or ReadonlyURLSearchParams.
 * @returns The filters.
 */
export function parseFilters(params: { get(name: string): string | null }): RunsFilters {
  const agent = params.get("agent");
  const repo = params.get("repo");
  const status = params.get("status");
  const range = params.get("range");
  return {
    agent: agent && UUID_RE.test(agent) ? agent : null,
    repo: repo ? repo : null,
    status: (STATUS_FILTERS as readonly string[]).includes(status ?? "") ? (status as StatusFilter) : null,
    range: (RANGES as readonly string[]).includes(range ?? "") ? (range as Range) : DEFAULT_RANGE,
  };
}

/**
 * Builds the page URL for a set of filters. The default range is written explicitly (AC-157).
 * @param filters The filters.
 * @returns Path plus query string.
 */
export function buildUrl(filters: RunsFilters): string {
  const qs = new URLSearchParams();
  if (filters.agent) qs.set("agent", filters.agent);
  if (filters.repo) qs.set("repo", filters.repo);
  if (filters.status) qs.set("status", filters.status);
  qs.set("range", filters.range);
  return `${CI_RUNS_PATH}?${qs.toString()}`;
}

/**
 * Maps page filters to the `useCiRuns` params.
 * @param filters The filters.
 * @returns API filter params (always includes `range`).
 */
export function toRunsParams(filters: RunsFilters) {
  return {
    ...(filters.agent ? { agent_id: filters.agent } : {}),
    ...(filters.repo ? { repo: filters.repo } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    range: filters.range,
  };
}

/**
 * Repository filter options: unique repos of the loaded runs plus the one selected in the URL (D19).
 * @param runs Loaded runs.
 * @param current Repository from the URL.
 * @returns Sorted unique repository names.
 */
export function repoOptions(runs: readonly CiRun[], current: string | null): string[] {
  const set = new Set(runs.map((r) => r.repo));
  if (current) set.add(current);
  return [...set].sort((a, b) => a.localeCompare(b));
}
