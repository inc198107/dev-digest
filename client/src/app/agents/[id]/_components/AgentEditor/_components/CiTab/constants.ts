import type { CiFailOn } from "@devdigest/shared";

/** The "Fail CI on" options in severity order; labels come from `ci.failOn.<value>`. */
export const FAIL_ON_VALUES: readonly CiFailOn[] = ["never", "critical", "warning", "any"];

/** DOM id of the visible reason shown under a disabled export action (AC-151). */
export const DISABLED_REASON_ID = "ci-tab-disabled-reason";

/** DOM id of the "Fail CI on" label. */
export const FAIL_ON_LABEL_ID = "ci-tab-fail-on-label";

/** DOM id of the "Fail CI on" help text. */
export const FAIL_ON_HELP_ID = "ci-tab-fail-on-help";
