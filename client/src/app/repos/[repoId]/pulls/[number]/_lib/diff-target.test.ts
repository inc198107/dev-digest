import { describe, it, expect } from "vitest";
import { parseDiffTarget, diffTargetHref } from "./diff-target";

describe("diff-target", () => {
  it("parses file and line, tolerating bad values", () => {
    expect(parseDiffTarget(new URLSearchParams("file=src/a.ts&line=12"))).toEqual({ file: "src/a.ts", line: 12 });
    expect(parseDiffTarget(new URLSearchParams("file=src/a.ts"))).toEqual({ file: "src/a.ts", line: null });
    for (const bad of ["0", "-3", "1.5", "abc", ""]) {
      expect(parseDiffTarget(new URLSearchParams({ file: "a.ts", line: bad }))?.line).toBeNull();
    }
    expect(parseDiffTarget(new URLSearchParams("line=3"))).toBeNull();
    expect(parseDiffTarget(new URLSearchParams("file="))).toBeNull();
  });

  it("builds an encoded href and round-trips", () => {
    const href = diffTargetHref("/repos/r/pulls/7", "src/a b&c.ts", 5);
    expect(href).toBe("/repos/r/pulls/7?tab=diff&file=src%2Fa%20b%26c.ts&line=5");
    expect(parseDiffTarget(new URL(href, "http://x").searchParams)).toEqual({ file: "src/a b&c.ts", line: 5 });
    expect(diffTargetHref("/p", "a.ts")).toBe("/p?tab=diff&file=a.ts");
  });
});
