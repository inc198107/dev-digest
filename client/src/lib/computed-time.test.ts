import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api";
import { formatComputedAt, isRateLimited } from "./computed-time";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");

describe("formatComputedAt", () => {
  it("formats relative to now and falls back to the raw input", () => {
    expect(formatComputedAt("2026-12-05T11:55:00.000Z", NOW)).toBe("5 minutes ago");
    expect(formatComputedAt("2026-12-05T09:00:00.000Z", NOW)).toBe("3 hours ago");
    expect(formatComputedAt("2026-12-03T12:00:00.000Z", NOW)).toBe("2 days ago");
    expect(formatComputedAt("2026-12-05T11:59:50.000Z", NOW)).toBe("this minute");
    expect(formatComputedAt("not a date", NOW)).toBe("not a date");
  });
});

describe("isRateLimited", () => {
  it("is true only for an ApiError with status 429", () => {
    expect(isRateLimited(new ApiError("slow down", 429))).toBe(true);
    expect(isRateLimited(new ApiError("boom", 500))).toBe(false);
    expect(isRateLimited(new Error("429"))).toBe(false);
  });
});
