import type { CiPostAs, CiTriggerEvent } from "@devdigest/shared";

/** `owner/name` of a GitHub repository, as the shared `CiRepoName` accepts it. */
export const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Longest accepted repository text. */
export const REPO_MAX_LENGTH = 200;

/** Pause after the last workflow edit before the preview is regenerated (D9). */
export const PREVIEW_DEBOUNCE_MS = 2000;

/** Longest accepted workflow text; longer text is never sent (AC-163). */
export const WORKFLOW_MAX_LENGTH = 20000;

/** Index of the last wizard step. */
export const LAST_STEP = 3;

/** Wizard steps, in order. Index = value of `step`. */
export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;

/** Triggers that are always on. */
export const ALWAYS_ON_TRIGGERS: readonly CiTriggerEvent[] = ["opened", "synchronize"];

/** Optional trigger, off by default. */
export const OPTIONAL_TRIGGER: CiTriggerEvent = "reopened";

/** Options of "Post results as"; the first one is recommended. */
export const POST_AS_OPTIONS: readonly CiPostAs[] = ["github_review", "pr_comment", "none"];

/** Name of the status check the workflow reports. */
export const CHECK_NAME = "devdigest-review";

/** Settings page where the GitHub token is added. */
export const API_KEYS_HREF = "/settings/api-keys";

/** Id linking the blocked Continue button to its visible reason. */
export const CONTINUE_REASON_ID = "ci-wizard-continue-reason";
