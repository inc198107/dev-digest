import { describe, it, expect } from "vitest";
import { displayStatus } from "./run-status";

describe("displayStatus", () => {
  it("maps every stored combination to the display status (AC-114)", () => {
    /** Behavioural contract: unverified wins over status; reasons only for Failed/Unverified. */
    expect(displayStatus({ status: "running", verification: null, reason: null })).toEqual({
      key: "running",
      reason: null,
    });
    /** A succeeded verified run must display as completed */
    expect(displayStatus({ status: "succeeded", verification: "verified", reason: null }).key).toBe("completed");
    /** A no-findings verified run must also display as completed */
    expect(displayStatus({ status: "no_findings", verification: "verified", reason: null }).key).toBe("completed");
    /** A failed run must display as failed and keep its reason */
    expect(displayStatus({ status: "failed", verification: null, reason: "Invalid result file" })).toEqual({
      key: "failed",
      reason: "Invalid result file",
    });
    /** An unverified run must display as unverified and keep its reason */
    expect(displayStatus({ status: "succeeded", verification: "unverified", reason: "Head commit does not match the run" })).toEqual({
      key: "unverified",
      reason: "Head commit does not match the run",
    });
    /** Unverified must win over a failed status */
    expect(displayStatus({ status: "failed", verification: "unverified", reason: "x" }).key).toBe("unverified");
  });
});
