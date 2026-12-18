/**
 * Covers: AC-3, AC-9, AC-10, AC-15, AC-27, AC-29, AC-37, AC-38, AC-48, AC-51, AC-131, AC-153, AC-163.
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useExportWizard, type ExportWizardMode } from "./useExportWizard";
import { AGENT, Providers, apiError, previewOf, repoCheck, stubFetch, type Call } from "./test-utils";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreUrlBlobs();
});

/** The URL blob helpers as they were before any test, restored after every test. */
const URL_ORIGINALS = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

/**
 * Defines the URL blob helpers (jsdom has none) so they can be restored afterwards.
 * @param createObjectURL Stub for URL.createObjectURL.
 * @param revokeObjectURL Stub for URL.revokeObjectURL.
 */
function stubUrlBlobs(createObjectURL: (blob: Blob) => string, revokeObjectURL: (url: string) => void) {
  Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true, writable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true, writable: true });
}

/** Puts the URL blob helpers back to their original state (or removes them when jsdom had none). */
function restoreUrlBlobs() {
  for (const key of ["createObjectURL", "revokeObjectURL"] as const) {
    const original = URL_ORIGINALS[key];
    if (original === undefined) delete (URL as unknown as Record<string, unknown>)[key];
    else Object.defineProperty(URL, key, { value: original, configurable: true, writable: true });
  }
}

/**
 * Renders the hook inside the providers.
 * @param mode How the wizard is opened.
 * @returns The hook result.
 */
function setup(mode: ExportWizardMode = { kind: "new" }) {
  return renderHook(() => useExportWizard(AGENT, mode), { wrapper: Providers });
}

/**
 * Counts recorded calls of one route.
 * @param calls Recorded calls.
 * @param method HTTP method.
 * @param path Pathname.
 * @returns How many matched.
 */
function count(calls: Call[], method: string, path: string): number {
  return calls.filter((c) => c.method === method && c.path === path).length;
}

const ROUTES = {
  "GET /ci/repo-check": { body: repoCheck() },
  "POST /agents/a1/export-ci/preview": { body: previewOf() },
};
const PREVIEW = "/agents/a1/export-ci/preview";

describe("useExportWizard", () => {
  it("AC-3 AC-9 AC-10 starts empty, sends no request for a bad format and checks a valid repository", async () => {
    const calls = stubFetch(ROUTES);
    const { result } = setup();

    /** a new wizard starts with an empty repository field (AC-3) */
    expect(result.current.repoInput).toBe("");

    act(() => result.current.setRepoInput("not a repo"));
    act(() => result.current.confirmRepo());
    /** a bad format shows the format state and sends no request (AC-9) */
    expect(result.current.target.kind).toBe("format");
    /** no request is sent for a bad format */
    expect(calls).toHaveLength(0);

    act(() => result.current.setRepoInput("acme/api"));
    act(() => result.current.confirmRepo());
    /** a valid repository reaches the ready state */
    await waitFor(() => expect(result.current.target.kind).toBe("ready"));
    /** a valid repository is checked once and unlocks Continue (AC-10) */
    expect(count(calls, "GET", "/ci/repo-check")).toBe(1);
    /** a ready repository allows Continue */
    expect(result.current.canContinue).toBe(true);

    act(() => result.current.setRepoInput("acme/other"));
    /** editing the field after a check blocks Continue until it is confirmed again (AC-16) */
    expect(result.current.canContinue).toBe(false);
  });

  it("AC-15 AC-131 prefills and checks the repository of update mode", async () => {
    stubFetch({ ...ROUTES, "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) } });
    const { result } = setup({ kind: "update", repos: ["acme/api", "acme/web"], initialRepo: "acme/web" });

    /** the clicked repository is prefilled (AC-131) */
    expect(result.current.repoInput).toBe("acme/web");
    /** the prefilled repository is checked in update mode */
    await waitFor(() => expect(result.current.target.kind).toBe("update"));
    /** an installed agent switches the wizard to update mode (AC-15) */
    expect(result.current.isUpdate).toBe(true);
  });

  it("AC-27 AC-29 AC-163 debounces edits into one preview, resets, and never sends a too-long workflow", async () => {
    const calls = stubFetch(ROUTES);
    const { result } = setup({ kind: "update", repos: ["acme/api"] });
    /** opening the wizard requests the first preview */
    await waitFor(() => expect(count(calls, "POST", PREVIEW)).toBe(1));

    act(() => result.current.setWorkflowDraft("name: a"));
    await act(() => vi.advanceTimersByTimeAsync(1500));
    act(() => result.current.setWorkflowDraft("name: ab"));
    await act(() => vi.advanceTimersByTimeAsync(1999));
    /** no preview request is sent before the 2 s pause after the last edit (AC-27) */
    expect(count(calls, "POST", PREVIEW)).toBe(1);

    await act(() => vi.advanceTimersByTimeAsync(2));
    /** the second preview is requested after the pause */
    await waitFor(() => expect(count(calls, "POST", PREVIEW)).toBe(2));
    /** after the pause exactly one request carries the latest draft (AC-27) */
    expect((calls.filter((c) => c.path === PREVIEW)[1]?.body as { workflow?: string }).workflow).toBe("name: ab");

    act(() => result.current.resetWorkflow());
    /** reset drops the edits (AC-29) */
    expect(result.current.workflowDraft).toBeNull();

    act(() => result.current.setWorkflowDraft("x".repeat(20001)));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    /** a workflow over 20,000 characters is flagged and never sent (AC-163) */
    expect(result.current.tooLong).toBe(true);
    /** every sent workflow is within the length limit */
    expect(calls.filter((c) => c.path === PREVIEW).every((c) => ((c.body as { workflow?: string }).workflow?.length ?? 0) <= 20000)).toBe(true);
  });

  it("AC-37 AC-38 AC-153 changes an option at once, and asks first when the workflow is edited", async () => {
    const calls = stubFetch(ROUTES);
    const { result } = setup({ kind: "update", repos: ["acme/api"] });
    /** the preview data loads */
    await waitFor(() => expect(result.current.preview.data).toBeDefined());

    act(() => result.current.setReopened(true));
    /** an unedited workflow is regenerated with the new trigger without asking (AC-37) */
    expect(result.current.options.triggers).toEqual(["opened", "synchronize", "reopened"]);
    /** the trigger change requests a new preview */
    await waitFor(() => expect(count(calls, "POST", PREVIEW)).toBe(2));

    act(() => result.current.setWorkflowDraft("edited"));
    act(() => result.current.requestOptionChange({ post_as: "none" }));
    /** an edited workflow holds the change until the user decides (AC-38) */
    expect(result.current.pendingChange).toEqual({ post_as: "none" });

    act(() => result.current.cancelOptionChange());
    /** cancel keeps the draft and the old option (AC-153) */
    expect(result.current.workflowDraft).toBe("edited");
    /** the old post-as option is kept after cancel */
    expect(result.current.options.post_as).toBe("github_review");

    act(() => result.current.requestOptionChange({ post_as: "none" }));
    act(() => result.current.confirmOptionChange());
    /** confirming applies the option and drops the edits (AC-38) */
    expect(result.current.options.post_as).toBe("none");
    /** confirming drops the edited draft */
    expect(result.current.workflowDraft).toBeNull();
  });

  it("AC-48 AC-51 installs through the wizard mutation and downloads the zip", async () => {
    const calls = stubFetch({
      ...ROUTES,
      "POST /agents/a1/export-ci": { status: 201, body: { installation: {}, files: [], pr_url: "https://github.com/acme/api/pull/1" } },
      "POST /agents/a1/export-ci/zip": { body: {} },
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    stubUrlBlobs(vi.fn(() => "blob:x"), vi.fn());
    const { result } = setup({ kind: "update", repos: ["acme/api"] });
    /** the preview data loads */
    await waitFor(() => expect(result.current.preview.data).toBeDefined());

    act(() => result.current.install());
    /** the install result carries the pull request URL */
    await waitFor(() => expect(result.current.installMutation.data?.pr_url).toBe("https://github.com/acme/api/pull/1"));
    /** install posts the confirmed repository and options (AC-48) */
    expect(calls.find((c) => c.method === "POST" && c.path === "/agents/a1/export-ci")?.body).toMatchObject({ repo: "acme/api", target: "gha" });

    act(() => result.current.downloadZip());
    /** the zip download finishes successfully */
    await waitFor(() => expect(result.current.zipMutation.isSuccess).toBe(true));
    /** the zip is requested from the zip route (AC-51) */
    expect(count(calls, "POST", "/agents/a1/export-ci/zip")).toBe(1);
  });

  it("AC-145 keeps a 5xx answer of the check as a failed state", async () => {
    stubFetch({ "GET /ci/repo-check": apiError(502, "external_service_error", "GitHub unavailable") });
    const { result } = setup({ kind: "update", repos: ["acme/api"] });
    /** a failed check ends in the failed state */
    await waitFor(() => expect(result.current.target.kind).toBe("failed"));
    /** the failure is a state of the wizard, not a thrown error (AC-145) */
    expect(result.current.canContinue).toBe(false);
  });
});
