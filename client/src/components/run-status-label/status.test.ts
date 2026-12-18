import { describe, it, expect } from "vitest";
import { statusView } from "./status";

describe("run status view", () => {
  it("SPEC-06 AC-141 maps every status to an icon and a text key", () => {
    /** Queued shows a clock. */
    expect(statusView("queued")).toEqual({ icon: "Clock", labelKey: "status.queued", spin: false });
    /** Running shows a spinning refresh icon. */
    expect(statusView("running")).toEqual({ icon: "RefreshCw", labelKey: "status.running", spin: true });
    /** Done shows a check. */
    expect(statusView("done").icon).toBe("CheckCircle");
    /** Failed shows a cross. */
    expect(statusView("failed").icon).toBe("XCircle");
    /** Cancelled shows a slash. */
    expect(statusView("cancelled").icon).toBe("Slash");
  });
});
