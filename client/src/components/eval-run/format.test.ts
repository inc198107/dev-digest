import { describe, it, expect } from "vitest";
import { formatCost, formatPp, formatRatio, shortHash } from "./format";

describe("eval-run format", () => {
  it("SPEC-05 AC-94 a missing ratio, delta or hash formats to null so the caller draws the dash", () => {
    /** An empty denominator is no data, never 0%. */
    expect(formatRatio(null)).toBeNull();
    /** An undefined ratio is no data and formats to null. */
    expect(formatRatio(undefined)).toBeNull();
    /** A null delta formats to null so no pp text is drawn. */
    expect(formatPp(null)).toBeNull();
    /** An empty hash formats to null. */
    expect(shortHash("")).toBeNull();
    /** A null hash formats to null. */
    expect(shortHash(null)).toBeNull();
    /** A real zero is data and stays visible. */
    expect(formatRatio(0)).toBe("0%");
    /** A fractional ratio keeps one decimal in the percentage. */
    expect(formatRatio(0.825)).toBe("82.5%");
    /** A whole-number ratio drops the decimal. */
    expect(formatRatio(0.8)).toBe("80%");
    /** A positive pp delta carries an explicit plus sign. */
    expect(formatPp(3)).toBe("+3.0");
    /** A negative pp delta keeps its minus sign. */
    expect(formatPp(-1.5)).toBe("-1.5");
    /** A zero pp delta shows no sign. */
    expect(formatPp(0)).toBe("0.0");
    /** A hash is shortened to its first six characters. */
    expect(shortHash("a1b2c3d4e5")).toBe("a1b2c3");
  });

  it("SPEC-05 AC-95 an unknown cost is null while a known zero cost reads $0.00", () => {
    /** Unknown cost → dash; zero cost is a known value. */
    expect(formatCost(null)).toBeNull();
    /** A known zero cost reads as two decimals, not a dash. */
    expect(formatCost(0)).toBe("$0.00");
    /** A cost under one cent keeps four decimals so it is not rounded to zero. */
    expect(formatCost(0.0013)).toBe("$0.0013");
    /** A cost under one dollar shows two decimals. */
    expect(formatCost(0.12)).toBe("$0.12");
    /** A cost above one dollar is rounded to cents. */
    expect(formatCost(1.234)).toBe("$1.23");
  });
});
