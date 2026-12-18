import { describe, it, expect } from "vitest";
import { formatRunTime, formatDurationSeconds, shortSha } from "./format";

describe("ci-runs format helpers", () => {
  it("formats the time as local YYYY-MM-DD HH:mm (AC-105)", () => {
    const d = new Date(2026, 11, 5, 9, 7, 30);

    /** Behavioural contract: local components, zero-padded, no seconds. */
    expect(formatRunTime(d.toISOString())).toBe("2026-12-05 09:07");
    expect(formatRunTime(null)).toBeNull();
    expect(formatRunTime("not a date")).toBeNull();
  });

  it("formats duration with one decimal, null when missing (AC-113)", () => {
    /** Behavioural contract: one decimal; missing means null so the caller shows a dash. */
    expect(formatDurationSeconds(12.345)).toBe("12.3");
    expect(formatDurationSeconds(3)).toBe("3.0");
    expect(formatDurationSeconds(null)).toBeNull();
    expect(formatDurationSeconds(undefined)).toBeNull();
  });

  it("shortens a sha to 7 characters (AC-108)", () => {
    /** Behavioural contract: 7 chars, null stays null. */
    expect(shortSha("0123456789abcdef")).toBe("0123456");
    expect(shortSha(null)).toBeNull();
  });
});
