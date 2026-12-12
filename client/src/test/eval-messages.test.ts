import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import messages from "../../messages/en/eval.json";

const t = createTranslator({ locale: "en", messages: { eval: messages }, namespace: "eval" });

describe("eval messages", () => {
  it("SPEC-05 AC-144 counts use ICU plural forms for 1 and 2", () => {
    expect(t("common.progress", { done: 0, total: 1 })).toBe("0 / 1 case");
    expect(t("common.progress", { done: 1, total: 2 })).toBe("1 / 2 cases");
    expect(t("common.errorCount", { count: 1 })).toBe("1 error");
    expect(t("common.errorCount", { count: 2 })).toBe("2 errors");
    expect(t("runDialog.body", { count: 1 })).toBe("Run 1 active case · at least 1 LLM call");
    expect(t("runDialog.body", { count: 2 })).toBe("Run 2 active cases · at least 2 LLM calls");
    expect(t("evalsTab.summaryMustNotFlag", { expected: 1, flagged: 0 })).toBe("1 location, flagged 0");
    expect(t("evalsTab.summaryMustNotFlag", { expected: 2, flagged: 1 })).toBe("2 locations, flagged 1");
  });

  it("SPEC-05 AC-144 carries the verbatim texts of AC-35, AC-48, AC-85 and AC-108", () => {
    expect(t("evalsTab.scoringNote")).toBe(
      "Scoring is mechanical: same file, overlapping lines, same category, and a must-mention term when set. No model call in the scorer.",
    );
    expect(t("caseEditor.draftBanner")).toBe("Negative case · seeded from a dismissed finding");
    expect(t("results.nearMissLabel")).toBe("location matched, topic did not");
    expect(t("fixDialog.changed")).toBe("The case changed since this run");
    expect(t("compare.datasetChanged", { added: 1, removed: 2, edited: 3 })).toBe(
      "Dataset changed: +1 / −2 / 3 edited",
    );
  });
});
