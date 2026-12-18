import { describe, it, expect } from "vitest";
import { displayStatus } from "./run-status";

describe("displayStatus", () => {
  it("maps every stored combination to the display status (AC-114)", () => {
    /** Behavioural contract: unverified wins over status; reasons only for Failed/Unverified. */
    expect(displayStatus({ status: "running", verification: null, reason: null })).toEqual({
      key: "running",
      reason: null,
    });
    expect(displayStatus({ status: "succeeded", verification: "verified", reason: null }).key).toBe("completed");
    expect(displayStatus({ status: "no_findings", verification: "verified", reason: null }).key).toBe("completed");
    expect(displayStatus({ status: "failed", verification: null, reason: "Invalid result file" })).toEqual({
      key: "failed",
      reason: "Invalid result file",
    });
    expect(displayStatus({ status: "succeeded", verification: "unverified", reason: "Head commit does not match the run" })).toEqual({
      key: "unverified",
      reason: "Head commit does not match the run",
    });
    expect(displayStatus({ status: "failed", verification: "unverified", reason: "x" }).key).toBe("unverified");
  });
});
