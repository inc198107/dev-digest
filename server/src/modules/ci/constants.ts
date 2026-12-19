/**
 * Export-to-CI module literals (domain ring). Literals only: no imports from outer rings.
 */

/** Branch the installation PR is opened from. */
export const CI_BRANCH = 'devdigest/ci';

/** Name of the GitHub check, equal to the id of the workflow job. */
export const CI_CHECK_NAME = 'devdigest-review';

/** File name of the generated workflow. */
export const CI_WORKFLOW_FILE = 'devdigest-review.yml';

/** Repository path of the generated workflow. */
export const CI_WORKFLOW_PATH = '.github/workflows/devdigest-review.yml';

/** Title of the installation pull request. */
export const CI_PR_TITLE = 'Add DevDigest CI review';

/** Name of the artifact the workflow uploads. */
export const CI_RESULT_ARTIFACT = 'devdigest-result';

/** File name of the result file inside the artifact. */
export const CI_RESULT_FILE = 'devdigest-result.json';

/** Version of the generated workflow template. Any template edit (pins included) raises it. */
export const CI_WORKFLOW_TEMPLATE_VERSION = 1;

/** A GitHub Action pinned to a full commit SHA. */
export interface CiActionPin {
  /** Action name, `owner/repo`. */
  action: string;
  /** Full 40-character commit SHA. */
  sha: string;
  /** Release tag the SHA belongs to. */
  tag: string;
}

/** Pinned actions used by the generated workflow (Decision D3). */
export const CI_ACTION_PINS: readonly CiActionPin[] = [
  { action: 'actions/checkout', sha: '3d3c42e5aac5ba805825da76410c181273ba90b1', tag: 'v7.0.1' },
  { action: 'actions/setup-node', sha: '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', tag: 'v7.2.0' },
  { action: 'actions/upload-artifact', sha: 'cf430e030ddbb5b0abf93d22962f4752f3646cd9', tag: 'v7.0.2' },
];

/** Most recent workflow runs listed per installation on one refresh. */
export const CI_RUNS_PER_REFRESH = 30;

/** Largest result file, zipped or unpacked, in bytes. */
export const CI_RESULT_MAX_BYTES = 256 * 1024;

/** Most entries a result zip may hold. */
export const CI_RESULT_MAX_ZIP_ENTRIES = 16;

/** Longest edited workflow accepted, in characters. */
export const CI_WORKFLOW_MAX_CHARS = 20000;

/** Page size of the CI runs list. */
export const CI_RUNS_PAGE_SIZE = 50;

/** Name of the repository secret the workflow reads. */
export const CI_OPENROUTER_SECRET = 'OPENROUTER_API_KEY';

/** Per-route rate limits (requests per window). */
export const CI_RATE_LIMITS = {
  repoCheck: { max: 30, timeWindow: '1 minute' },
  preview: { max: 30, timeWindow: '1 minute' },
  zip: { max: 30, timeWindow: '1 minute' },
  install: { max: 5, timeWindow: '1 minute' },
  refresh: { max: 6, timeWindow: '1 minute' },
} as const;

/** Reasons a run is listed as Failed or Unverified (AC-85 to AC-87, verbatim from the spec). */
export const CI_RUN_REASONS = {
  cancelled: 'Cancelled \u2014 a newer run replaced it',
  noResultFile: 'No result file \u2014 see the job log',
  resultExpired: 'Result file expired (kept 30 days)',
  invalidResultFile: 'Invalid result file',
} as const;

/** Fixed reason texts of the AC-88 metadata checks. */
export const CI_METADATA_REASONS = {
  repoId: 'Repository id does not match the run',
  prNumber: 'Pull request number does not match the run',
  headSha: 'Head commit does not match the run',
  runId: 'Run id does not match the run',
  runAttempt: 'Run attempt does not match the run',
  workflowPath: 'Workflow path is not .github/workflows/devdigest-review.yml',
  event: 'Run event is not pull_request',
  headRepo: 'Head repository is not the base repository',
} as const;

/**
 * Builds the AC-89 reason for a path that differs from the exported version.
 *
 * @param path Repository path of the file.
 * @returns The reason text.
 */
export const ciDiffersReason = (path: string): string => `${path} differs from the exported version`;

/**
 * Builds the AC-89 reason for a path that is absent at the head commit.
 *
 * @param path Repository path of the file.
 * @returns The reason text.
 */
export const ciMissingReason = (path: string): string => `${path} is missing at the head commit`;

/** The job condition of the generated workflow: runs only when the head repository is the base repository. */
export const CI_FORK_GUARD_CONDITION = 'github.event.pull_request.head.repo.full_name == github.repository';
