import { describe, it, expect } from "vitest";
import { collapseUnchanged, diffCounts, lineDiff, MAX_LCS_CELLS, type DiffLine } from "./line-diff";

/**
 * @param lines A diff.
 * @returns The diff as compact strings (" a", "+b", "-c").
 */
function compact(lines: DiffLine[]): string[] {
  return lines.map((l) => (l.kind === "same" ? " " : l.kind === "add" ? "+" : "-") + l.text);
}

describe("lineDiff", () => {
  it("marks every line of identical texts as unchanged", () => {
    const diff = lineDiff("# Rule\n\n- one", "# Rule\n\n- one");
    /** identical texts render every line as unchanged context */
    expect(compact(diff)).toEqual([" # Rule", " ", " - one"]);
    /** identical texts report zero added and zero removed lines */
    expect(diffCounts(diff)).toEqual({ added: 0, removed: 0 });
  });

  it("finds an added line in the middle and numbers both sides", () => {
    const diff = lineDiff("a\nb\nc", "a\nb\nnew\nc");
    /** an inserted line appears exactly where it was added, surrounded by unchanged lines */
    expect(compact(diff)).toEqual([" a", " b", "+new", " c"]);
    /** the added line has no old line number and gets its new line number */
    expect(diff[2]).toEqual({ kind: "add", text: "new", oldNo: null, newNo: 3 });
    /** unchanged lines after an insertion keep their old number and a shifted new number */
    expect(diff[3]).toEqual({ kind: "same", text: "c", oldNo: 3, newNo: 4 });
  });

  it("shows a changed line as a removal followed by an addition", () => {
    const diff = lineDiff("- check nulls\n- check empty", "- check nulls\n- check empty arrays");
    /** an edited line is shown as the old line removed followed by the new line added */
    expect(compact(diff)).toEqual([" - check nulls", "-- check empty", "+- check empty arrays"]);
    /** an edited line counts as one addition and one removal */
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 1 });
  });

  it("keeps the longest common subsequence when lines move around", () => {
    const diff = lineDiff("a\nb\nc\nd", "b\nc\na\nd");
    /** reordered lines keep the longest common run as unchanged context */
    expect(compact(diff).filter((l) => l.startsWith(" "))).toEqual([" b", " c", " d"]);
    /** a moved line counts as one removal and one addition */
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 1 });
  });

  it("treats CRLF and LF line ends alike", () => {
    /** CRLF versus LF line endings are not reported as changes */
    expect(diffCounts(lineDiff("a\r\nb", "a\nb"))).toEqual({ added: 0, removed: 0 });
  });

  it("falls back to remove-all/add-all for a huge changed middle", () => {
    const size = Math.ceil(Math.sqrt(MAX_LCS_CELLS)) + 1;
    const before = Array.from({ length: size }, (_, i) => `old ${i}`).join("\n");
    const after = Array.from({ length: size }, (_, i) => `new ${i}`).join("\n");
    const diff = lineDiff(before, after);
    /** the fallback marks every old line removed and every new line added */
    expect(diffCounts(diff)).toEqual({ added: size, removed: size });
    /** in the fallback removals come first */
    expect(diff[0]?.kind).toBe("del");
    /** in the fallback additions follow all removals */
    expect(diff[size]?.kind).toBe("add");
  });
});

describe("collapseUnchanged", () => {
  it("folds unchanged runs outside the context around a change", () => {
    const before = ["1", "2", "3", "4", "5", "6", "7", "8"].join("\n");
    const after = ["1", "2", "3", "4", "five", "6", "7", "8"].join("\n");
    const rows = collapseUnchanged(lineDiff(before, after), 1);
    /** unchanged runs beyond the context window fold into skip rows with their line counts */
    expect(rows.map((r) => (r.kind === "skip" ? `…${r.count}` : r.kind[0] + r.text))).toEqual([
      "…3",
      "s4",
      "d5",
      "afive",
      "s6",
      "…2",
    ]);
  });

  it("folds a diff without changes into one skip row", () => {
    /** a diff with no changes collapses to a single skip row covering all lines */
    expect(collapseUnchanged(lineDiff("a\nb", "a\nb"))).toEqual([{ kind: "skip", count: 2 }]);
  });
});

describe("lineDiff on multi-line prompts", () => {
  /**
   * SPEC-05 AC-120: a prompt diff shows exactly the replaced and inserted lines.
   */
  it("SPEC-05 AC-120 diffs two multi-line prompts into add/del lines", () => {
    const before = "You are a reviewer.\nCheck security.\nBe brief.";
    const after = "You are a reviewer.\nCheck security and performance.\nBe brief.\nCite the line.";
    const diff = lineDiff(before, after);
    /** The unchanged first and third lines stay, the second is replaced and a line is appended. */
    expect(compact(diff)).toEqual([
      " You are a reviewer.",
      "-Check security.",
      "+Check security and performance.",
      " Be brief.",
      "+Cite the line.",
    ]);
    /** the prompt diff counts two additions and one removal (AC-120) */
    expect(diffCounts(diff)).toEqual({ added: 2, removed: 1 });
  });
});
