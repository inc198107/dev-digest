import { describe, it, expect } from "vitest";
import type { AgentRunEstimate } from "@devdigest/shared";
import { formatSeconds, totalEstimate, MAX_AGENTS_PER_RUN, MAX_PARALLEL_AGENTS } from "./run-estimates";

/** Builds an estimate row with a sample, a duration and a cost. */
function est(ms: number | null, cost: number | null, sample = 3): AgentRunEstimate {
  return { agent_id: "a", model: "m", sample_size: sample, median_duration_ms: ms, median_cost_usd: cost };
}

describe("run estimates", () => {
  it("SPEC-06 AC-60 formats seconds with one decimal", () => {
    /** One decimal place, as the dropdown shows "~N.Ns". */
    expect(formatSeconds(6200)).toBe("6.2");
    /** A whole second keeps the trailing zero. */
    expect(formatSeconds(3000)).toBe("3.0");
  });

  it("SPEC-06 AC-81 exposes the run limits", () => {
    /** At most 8 agents per run. */
    expect(MAX_AGENTS_PER_RUN).toBe(8);
    /** At most 4 agents run at the same time. */
    expect(MAX_PARALLEL_AGENTS).toBe(4);
  });

  it.each([
    [1, 5],
    [4, 5],
    [5, 10],
    [8, 10],
  ])("SPEC-06 AC-81 total for %i agents is %i seconds", (n, expectedSeconds) => {
    const selected = Array.from({ length: n }, () => est(5000, 0.01));
    const total = totalEstimate(selected);
    /** The largest median (5 s) is multiplied by ceil(N / 4) rounds. */
    expect(total.seconds).toBe(expectedSeconds);
    /** The cost is the sum of the cost medians. */
    expect(total.costUsd).toBeCloseTo(0.01 * n, 10);
    /** Every agent has an estimate. */
    expect(total.withoutEstimate).toBe(0);
  });

  it("SPEC-06 AC-81 uses the largest duration median", () => {
    /** The largest of 2 s, 7 s and 4 s is 7 s in one round. */
    expect(totalEstimate([est(2000, 0.1), est(7000, 0.2), est(4000, 0.3)]).seconds).toBe(7);
  });

  it("SPEC-06 AC-82 leaves agents without an estimate out and counts them", () => {
    const total = totalEstimate([est(2000, 0.1), undefined, est(null, null, 0)]);
    /** Only the one agent with an estimate counts. */
    expect(total).toEqual({ seconds: 2, costUsd: 0.1, withoutEstimate: 2 });
  });

  it("SPEC-06 AC-82 returns unknown totals when no agent has an estimate", () => {
    /** Neither duration nor cost is known; all agents are listed as without estimate. */
    expect(totalEstimate([undefined, undefined])).toEqual({ seconds: null, costUsd: null, withoutEstimate: 2 });
  });

  it("SPEC-06 AC-81 skips a null cost median but keeps the duration", () => {
    const total = totalEstimate([est(3000, null), est(1000, 0.5)]);
    /** The null cost does not enter the sum. */
    expect(total.costUsd).toBe(0.5);
    /** The duration of the agent with an unknown cost still counts. */
    expect(total.seconds).toBe(3);
    /** Both agents have an estimate row. */
    expect(total.withoutEstimate).toBe(0);
  });

  it("SPEC-06 AC-81 reports an unknown cost when every cost median is null", () => {
    /** All costs unknown means the cost total is unknown, not zero. */
    expect(totalEstimate([est(1000, null)]).costUsd).toBeNull();
  });
});
