import { describe, it, expect } from "vitest";
import { repoUrl, prUrl, commitUrl, workflowFileUrl, actionsSecretsUrl, safeHttpUrl } from "./links";

describe("ci-runs links", () => {
  it("builds github.com links", () => {
    /** Behavioural contract: each helper points at the matching GitHub page. */
    expect(repoUrl("acme/api")).toBe("https://github.com/acme/api");
    /** The PR helper must point at the pull request page */
    expect(prUrl("acme/api", 7)).toBe("https://github.com/acme/api/pull/7");
    /** The commit helper must point at the commit page */
    expect(commitUrl("acme/api", "abc1234")).toBe("https://github.com/acme/api/commit/abc1234");
    /** The workflow helper must point at the workflow file on the given ref */
    expect(workflowFileUrl("acme/api", "release/1")).toBe(
      "https://github.com/acme/api/blob/release/1/.github/workflows/devdigest-review.yml",
    );
    /** The secrets helper must point at the repo Actions secrets settings */
    expect(actionsSecretsUrl("acme/api")).toBe("https://github.com/acme/api/settings/secrets/actions");
  });

  it("accepts only http(s) job URLs", () => {
    /** Behavioural contract: other schemes and garbage become null. */
    expect(safeHttpUrl("https://github.com/a/b/actions/runs/1")).toBe("https://github.com/a/b/actions/runs/1");
    /** A javascript: URL must be rejected */
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    /** Garbage input must be rejected */
    expect(safeHttpUrl("nope")).toBeNull();
    /** A null URL must stay null */
    expect(safeHttpUrl(null)).toBeNull();
  });
});
