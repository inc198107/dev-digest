import type { EvalPairKind, FindingCategory } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Closed set of finding categories; the Record type makes a new contract value a compile error here. */
const CATEGORY_SET: Record<FindingCategory, true> = { bug: true, security: true, perf: true, style: true, test: true };

/** Categories offered by the case-fix dialog. */
export const CATEGORIES = Object.keys(CATEGORY_SET) as FindingCategory[];

/** Icon and colours of a pair kind badge; the text comes from `eval.results.kind`. */
export const PAIR_KIND_VISUAL: Record<EvalPairKind, { icon: IconName; color: string; bg: string }> = {
  match: { icon: "CheckCircle", color: "var(--ok)", bg: "var(--ok-bg)" },
  violation: { icon: "XCircle", color: "var(--crit)", bg: "var(--crit-bg)" },
  near_miss: { icon: "AlertTriangle", color: "var(--warn)", bg: "var(--warn-bg)" },
};

/** Longest inline code span offered as a must-mention term. */
export const MAX_TERM_LENGTH = 80;
