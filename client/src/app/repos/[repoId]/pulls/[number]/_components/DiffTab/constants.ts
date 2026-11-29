import type { SmartDiffRole } from "@devdigest/shared";

/** Roles whose group starts collapsed (low review value). */
export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole> = new Set<SmartDiffRole>(["docs", "boilerplate"]);

/** i18n key (inside `prReview.smartDiff`) of each role's label. */
export const ROLE_LABEL_KEY: Record<SmartDiffRole, string> = {
  core: "coreLabel",
  tests: "testsLabel",
  wiring: "wiringLabel",
  docs: "docsLabel",
  boilerplate: "boilerplateLabel",
};

/** i18n key (inside `prReview.smartDiff`) of each severity's caption; INFO has none. */
export const SEVERITY_LABEL_KEY: Record<string, "blocker" | "warning" | "suggestion"> = {
  CRITICAL: "blocker",
  WARNING: "warning",
  SUGGESTION: "suggestion",
};
