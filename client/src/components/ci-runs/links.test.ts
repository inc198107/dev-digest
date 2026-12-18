import { describe, it, expect } from "vitest";
import { repoUrl, prUrl, commitUrl, workflowFileUrl, actionsSecretsUrl, safeHttpUrl } from "./links";

describe("ci-runs links", () => {
  it("builds github.com links", () => {
    /** Behavioural contract: each helper points at the matching GitHub page. */
    expect(repoUrl("acme/api")).toBe("https://github.com/acme/api");
    expect(prUrl("acme/api", 7)).toBe("https://github.com/acme/api/pull/7");
    expect(commitUrl("acme/api", "abc1234")).toBe("https://github.com/acme/api/commit/abc1234");
    expect(workflowFileUrl("acme/api", "release/1")).toBe(
      "https://github.com/acme/api/blob/release/1/.github/workflows/devdigest-review.yml",
    );
    expect(actionsSecretsUrl("acme/api")).toBe("https://github.com/acme/api/settings/secrets/actions");
  });

  it("accepts only http(s) job URLs", () => {
    /** Behavioural contract: other schemes and garbage become null. */
    expect(safeHttpUrl("https://github.com/a/b/actions/runs/1")).toBe("https://github.com/a/b/actions/runs/1");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("nope")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});
