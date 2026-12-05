import { describe, it, expect } from "vitest";
import { isResyncSettled } from "./blast";

const START = Date.parse("2026-12-03T10:00:00.000Z");

describe("isResyncSettled", () => {
  it("is false while the state is not loaded", () => {
    expect(isResyncSettled(undefined, START)).toBe(false);
    expect(isResyncSettled(null, START)).toBe(false);
  });

  it("is false while updatedAt predates the resync start", () => {
    expect(isResyncSettled({ updatedAt: "2026-12-03T09:59:59.000Z" }, START)).toBe(false);
  });

  it("is true once updatedAt reaches or passes the start", () => {
    expect(isResyncSettled({ updatedAt: "2026-12-03T10:00:00.000Z" }, START)).toBe(true);
    expect(isResyncSettled({ updatedAt: "2026-12-03T10:00:05.000Z" }, START)).toBe(true);
  });

  it("never settles on an unparseable timestamp", () => {
    expect(isResyncSettled({ updatedAt: "not a date" }, START)).toBe(false);
  });
});
