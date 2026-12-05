import { describe, it, expect } from "vitest";
import { agoSince } from "./relative-time";

const NOW = new Date("2026-12-05T12:00:00Z");

describe("agoSince", () => {
  it("rounds down to the largest whole unit", () => {
    expect(agoSince("2026-12-05T11:59:30Z", NOW)).toEqual({ unit: "justNow", count: 0 });
    expect(agoSince("2026-12-05T11:57:00Z", NOW)).toEqual({ unit: "minutes", count: 3 });
    expect(agoSince("2026-12-05T09:00:00Z", NOW)).toEqual({ unit: "hours", count: 3 });
    expect(agoSince("2026-12-02T12:00:00Z", NOW)).toEqual({ unit: "days", count: 3 });
  });

  it("treats a future time as just now", () => {
    expect(agoSince("2026-12-05T13:00:00Z", NOW)).toEqual({ unit: "justNow", count: 0 });
  });
});
