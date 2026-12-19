import { describe, it, expect } from "vitest";
import { sortFindings } from "./finding-order";

describe("finding order", () => {
  it("SPEC-06 AC-102 orders by severity, then file, then start line", () => {
    const sorted = sortFindings([
      { severity: "SUGGESTION", file: "a.ts", start_line: 1 },
      { severity: "WARNING", file: "b.ts", start_line: 9 },
      { severity: "CRITICAL", file: "z.ts", start_line: 5 },
      { severity: "WARNING", file: "b.ts", start_line: 2 },
      { severity: "WARNING", file: "a.ts", start_line: 30 },
    ] as const);
    /** Critical first, then warnings by file and line, then suggestions. */
    expect(sorted.map((f) => `${f.severity}:${f.file}:${f.start_line}`)).toEqual([
      "CRITICAL:z.ts:5",
      "WARNING:a.ts:30",
      "WARNING:b.ts:2",
      "WARNING:b.ts:9",
      "SUGGESTION:a.ts:1",
    ]);
  });

  it("SPEC-06 AC-102 does not mutate its input", () => {
    const input = [
      { severity: "SUGGESTION", file: "a.ts", start_line: 1 },
      { severity: "CRITICAL", file: "a.ts", start_line: 1 },
    ] as const;
    sortFindings(input);
    /** The original order is kept. */
    expect(input[0].severity).toBe("SUGGESTION");
  });
});
