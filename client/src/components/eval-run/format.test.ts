import { describe, it, expect } from "vitest";
import { formatCost, formatPp, formatRatio, shortHash } from "./format";

describe("eval-run format", () => {
  it("SPEC-05 AC-94 a missing ratio, delta or hash formats to null so the caller draws the dash", () => {
    /** An empty denominator is no data, never 0%. */
    expect(formatRatio(null)).toBeNull();
    expect(formatRatio(undefined)).toBeNull();
    expect(formatPp(null)).toBeNull();
    expect(shortHash("")).toBeNull();
    expect(shortHash(null)).toBeNull();
    /** A real zero is data and stays visible. */
    expect(formatRatio(0)).toBe("0%");
    expect(formatRatio(0.825)).toBe("82.5%");
    expect(formatRatio(0.8)).toBe("80%");
    expect(formatPp(3)).toBe("+3.0");
    expect(formatPp(-1.5)).toBe("-1.5");
    expect(formatPp(0)).toBe("0.0");
    expect(shortHash("a1b2c3d4e5")).toBe("a1b2c3");
  });

  it("SPEC-05 AC-95 an unknown cost is null while a known zero cost reads $0.00", () => {
    /** Unknown cost → dash; zero cost is a known value. */
    expect(formatCost(null)).toBeNull();
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost(0.0013)).toBe("$0.0013");
    expect(formatCost(0.12)).toBe("$0.12");
    expect(formatCost(1.234)).toBe("$1.23");
  });
});
