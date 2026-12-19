import { describe, it, expect } from "vitest";
import { formatTokens } from "./format";
import { formatSeconds } from "@/lib/run-estimates";

describe("multi-agent formatters", () => {
  it("SPEC-06 AC-90 formats wall-clock seconds and token counts", () => {
    /** Wall clock has one decimal. */
    expect(formatSeconds(12400)).toBe("12.4");
    /** Tokens get thousands separators. */
    expect(formatTokens(12345)).toBe("12,345");
  });
});
