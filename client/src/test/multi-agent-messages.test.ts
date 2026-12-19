import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import messages from "../../messages/en/runs.json";

const t = createTranslator({ locale: "en", messages: { runs: messages }, namespace: "runs" });

/** Collects the dotted paths of all string leaves of a message object. */
function leafPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === "string" ? [prefix + key] : leafPaths(value as Record<string, unknown>, `${prefix}${key}.`),
  );
}

const CATALOG_KEYS = [
  "deletedAgent",
  "status.queued",
  "status.running",
  "status.done",
  "status.failed",
  "status.cancelled",
  "column.noFindings",
  "column.findingsCount",
  "column.region",
  "column.duration",
  "column.score",
  "column.location",
  "tabs.noSummary",
  "tabs.list",
  "tabs.durationCost",
  "alsoFlagged.label",
  "alsoFlagged.chip",
  "conflicts.title",
  "conflicts.onlyConflicts",
  "conflicts.empty",
  "conflicts.didNotFlag",
  "conflicts.noResult",
  "conflicts.noFindings",
  "conflicts.location",
  "conflicts.showRationale",
  "conflicts.hideRationale",
  "configure.title",
  "configure.step1",
  "configure.step2",
  "configure.prLabel",
  "configure.prPlaceholder",
  "configure.prItem",
  "configure.prNotInRepo",
  "configure.pickPrFirst",
  "configure.selectAll",
  "configure.clearAll",
  "configure.estimate",
  "configure.noEstimate",
  "configure.total",
  "configure.totalWithout",
  "configure.runNone",
  "configure.runOne",
  "configure.runMany",
  "configure.running",
  "configure.maxHint",
  "configure.noAgents.title",
  "configure.noAgents.body",
  "configure.noAgents.cta",
  "configure.noPulls",
  "configure.openPulls",
  "configure.loadError",
  "configure.retry",
  "results.title",
  "results.configureRun",
  "results.subtitle",
  "results.view.label",
  "results.view.columns",
  "results.view.tabs",
  "results.meta.agents",
  "results.meta.wallClock",
  "results.meta.running",
  "results.meta.tokens",
  "results.loading",
  "results.notFound",
  "results.toConfigure",
  "results.loadError",
  "results.retry",
  "results.noRunsLeft",
  "results.retryFailed",
  "results.retryOf",
  "results.retryOfLink",
  "results.cancelAll",
  "results.cancelled",
  "results.announce",
  "results.announceDone",
];

describe("multi-agent messages", () => {
  it("SPEC-06 AC-147 the catalog holds every key the feature uses", () => {
    const present = new Set(leafPaths(messages));
    /** No key of the planned catalog is missing from runs.json. */
    expect(CATALOG_KEYS.filter((k) => !present.has(k))).toEqual([]);
  });

  it("SPEC-06 AC-147 counts use ICU plural forms for 1 and 3", () => {
    /** One finding is singular. */
    expect(t("column.findingsCount", { count: 1 })).toBe("1 finding");
    /** Three findings are plural. */
    expect(t("column.findingsCount", { count: 3 })).toBe("3 findings");
    /** The subtitle counts selected agents. */
    expect(t("results.subtitle", { count: 1 })).toBe("1 selected agent · up to 4 in parallel");
    /** The subtitle uses the plural form for several selected agents (AC-147). */
    expect(t("results.subtitle", { count: 3 })).toBe("3 selected agents · up to 4 in parallel");
    /** The meta line counts agents. */
    expect(t("results.meta.agents", { count: 1 })).toBe("1 agent");
    /** The meta line uses the plural form for two agents (AC-147). */
    expect(t("results.meta.agents", { count: 2 })).toBe("2 agents");
    /** The cancel announcement counts agent runs. */
    expect(t("results.cancelled", { count: 1 })).toBe("Cancelled 1 agent run");
    /** The cancel announcement uses the plural form for two runs (AC-147). */
    expect(t("results.cancelled", { count: 2 })).toBe("Cancelled 2 agent runs");
  });

  it("SPEC-06 AC-147 carries the verbatim texts of the spec", () => {
    /** Empty state of the Configure run page (AC-85). */
    expect(t("configure.noAgents.title")).toBe("Enable agents to run reviews");
    /** The call-to-action of the empty state reads as the spec states (AC-85). */
    expect(t("configure.noAgents.cta")).toBe("Go to Agents");
    /** Step 2 without a PR (AC-75). */
    expect(t("configure.pickPrFirst")).toBe("Pick a pull request first");
    /** Estimate fallback (AC-60, AC-76). */
    expect(t("configure.noEstimate")).toBe("no estimate yet");
    /** Run button labels (AC-80). */
    expect(t("configure.runNone")).toBe("Select agents");
    /** The single-agent run button reads as the spec states (AC-80). */
    expect(t("configure.runOne")).toBe("Run 1 agent");
    /** The multi-agent run button shows the number of selected agents (AC-80). */
    expect(t("configure.runMany", { count: 3 })).toBe("Run multi-agent review (3)");
    /** Total estimate (AC-81, AC-82). */
    expect(t("configure.total", { seconds: "12.4", cost: "$0.042" })).toBe("≈ 12.4s · $0.042 · up to 4 in parallel");
    /** The total estimate notes how many agents have no estimate (AC-82). */
    expect(t("configure.totalWithout", { count: 2 })).toBe("+ 2 without estimate");
    /** Unknown PR notice (AC-74). */
    expect(t("configure.prNotInRepo", { number: 7 })).toBe("PR #7 is not in this repository");
    /** Column and conflict texts (AC-99, AC-103, AC-122, AC-123, AC-130). */
    expect(t("deletedAgent")).toBe("Deleted agent");
    /** An empty column reads as the spec states (AC-103). */
    expect(t("column.noFindings")).toBe("No findings.");
    /** An agent that did not flag reads as the spec states (AC-122). */
    expect(t("conflicts.didNotFlag")).toBe("did not flag");
    /** A run without result reads as the spec states (AC-123). */
    expect(t("conflicts.noResult")).toBe("no result");
    /** The no-findings message of the disagreement block reads as the spec states (AC-130). */
    expect(t("conflicts.noFindings")).toBe("No findings from any agent.");
    /** Switch name (AC-140) and live announcements (AC-142). */
    expect(t("conflicts.onlyConflicts")).toBe("Show only conflicts");
    /** The live announcement for a failed agent names the agent and its status (AC-142). */
    expect(t("results.announce", { agent: "Security", status: "Failed" })).toBe("Security: Failed");
    /** The live announcement for a finished agent adds the finding count (AC-142). */
    expect(t("results.announceDone", { agent: "Security", status: "Done", count: 1 })).toBe("Security: Done, 1 finding");
  });
});
