import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import messages from "../../messages/en/eval.json";

const t = createTranslator({ locale: "en", messages: { eval: messages }, namespace: "eval" });

describe("eval messages", () => {
  it("SPEC-05 AC-144 counts use ICU plural forms for 1 and 2", () => {
    /** Singular progress reads "case" without a plural s. */
    expect(t("common.progress", { done: 0, total: 1 })).toBe("0 / 1 case");
    /** Plural progress reads "cases" for a count above one. */
    expect(t("common.progress", { done: 1, total: 2 })).toBe("1 / 2 cases");
    /** One error is counted in the singular. */
    expect(t("common.errorCount", { count: 1 })).toBe("1 error");
    /** Several errors are counted in the plural. */
    expect(t("common.errorCount", { count: 2 })).toBe("2 errors");
    /** The run dialog body uses singular case and call forms for one case. */
    expect(t("runDialog.body", { count: 1 })).toBe("Run 1 active case · at least 1 LLM call");
    /** The run dialog body uses plural case and call forms for two cases. */
    expect(t("runDialog.body", { count: 2 })).toBe("Run 2 active cases · at least 2 LLM calls");
    /** The must-not-flag summary says "location" for one expected location. */
    expect(t("evalsTab.summaryMustNotFlag", { expected: 1, flagged: 0 })).toBe("1 location, flagged 0");
    /** The must-not-flag summary says "locations" for several expected locations. */
    expect(t("evalsTab.summaryMustNotFlag", { expected: 2, flagged: 1 })).toBe("2 locations, flagged 1");
  });

  it("SPEC-05 AC-144 carries the verbatim texts of AC-35, AC-48, AC-85 and AC-108", () => {
    /** The scoring note keeps its verbatim wording and states the scorer makes no model call (AC-35). */
    expect(t("evalsTab.scoringNote")).toBe(
      "Scoring is mechanical: same file, overlapping lines, same category, and a must-mention term when set. No model call in the scorer.",
    );
    /** The negative-case draft banner keeps its verbatim wording (AC-48). */
    expect(t("caseEditor.draftBanner")).toBe("Negative case · seeded from a dismissed finding");
    /** The near-miss label keeps its verbatim wording (AC-85). */
    expect(t("results.nearMissLabel")).toBe("location matched, topic did not");
    /** The fix dialog changed-case notice keeps its verbatim wording (AC-85). */
    expect(t("fixDialog.changed")).toBe("The case changed since this run");
    /** The compare dialog dataset-changed banner keeps its verbatim wording with the +/-/edited counts (AC-108). */
    expect(t("compare.datasetChanged", { added: 1, removed: 2, edited: 3 })).toBe(
      "Dataset changed: +1 / −2 / 3 edited",
    );
  });
});
