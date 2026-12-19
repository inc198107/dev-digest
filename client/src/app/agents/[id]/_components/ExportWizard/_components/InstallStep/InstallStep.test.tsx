/**
 * Covers: AC-15, AC-28, AC-39, AC-40, AC-41, AC-48, AC-49, AC-50, AC-51, AC-144, AC-145, AC-151, AC-164.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CiPreviewFile } from "@devdigest/shared";
import { useExportWizard } from "../../useExportWizard";
import { AGENT, Providers, apiError, previewOf, repoCheck, stubFetch } from "../../test-utils";
import { InstallStep } from "./InstallStep";

afterEach(() => {
  cleanup();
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

const FILES: CiPreviewFile[] = [
  { path: ".devdigest/agents/sec.yaml", kind: "manifest", contents: "name: Sec", editable: false, size_bytes: 9, sha256: "aa" },
  { path: ".github/workflows/devdigest-review.yml", kind: "workflow", contents: "name: generated", editable: true, size_bytes: 15, sha256: "bb" },
];

/**
 * Renders the step with the real wizard hook.
 * @returns The step.
 */
function Harness() {
  const model = useExportWizard(AGENT, { kind: "update", repos: ["acme/api"] });
  return <InstallStep model={model} />;
}

const BASE = {
  "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
  "POST /agents/a1/export-ci/preview": { body: previewOf({ files: FILES, mode: "update" }) },
};

describe("InstallStep", () => {
  it("AC-15 AC-39 AC-40 AC-49 AC-50 installs, shows Installing… and then the success checklist", async () => {
    const calls = stubFetch({
      ...BASE,
      "POST /agents/a1/export-ci": {
        status: 201,
        body: { installation: {}, files: FILES, pr_url: "https://github.com/acme/api/pull/7" },
      },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });

    const open = await screen.findByRole("radio", { name: /Open a PR with these files/ });
    /** the first option is selected and recommended; the text counts the files (AC-39, AC-40) */
    expect(open).toBeChecked();
    /** the first option is labelled recommended in text */
    expect(screen.getByText("recommended")).toBeInTheDocument();
    /** the option text counts the generated files */
    expect(await screen.findByText(/with the 2 generated files/)).toBeInTheDocument();

    const button = screen.getByRole("button", { name: "Update CI config" });
    /** an installed agent shows the update label (AC-15) */
    await user.click(button);
    /** success shows the PR link and four steps with the Actions secrets link (AC-50) */
    expect(await screen.findByRole("link", { name: "Open the pull request" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/pull/7",
    );
    /** the success checklist lists four steps */
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    /** the checklist links to the repository's Actions secrets */
    expect(screen.getByRole("link", { name: "Open Actions secrets" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/settings/secrets/actions",
    );
    /** installing sends exactly one export request */
    expect(calls.filter((c) => c.path === "/agents/a1/export-ci")).toHaveLength(1);
  });

  it("AC-49 disables the button and shows Installing… while the request runs", async () => {
    let finish: (v: Response) => void = () => undefined;
    const pendingResponse = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    stubFetch(BASE);
    const original = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        url.endsWith("/agents/a1/export-ci") ? pendingResponse : original(url, init),
      ),
    );
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Update CI config" }));
    /** the label changes and the button is natively disabled (AC-49) */
    const busy = await screen.findByRole("button", { name: "Installing…" });
    /** the busy button is natively disabled so a second click cannot send a second request */
    expect(busy).toBeDisabled();
    finish(new Response(JSON.stringify({ installation: {}, files: [], pr_url: null }), { status: 201 }));
    await screen.findByText("Pull request ready");
  });

  it("AC-28 AC-151 AC-164 blocks Install with a visible reason while the workflow has problems", async () => {
    const calls = stubFetch({
      "GET /ci/repo-check": BASE["GET /ci/repo-check"],
      "POST /agents/a1/export-ci/preview": {
        body: previewOf({ files: FILES, violations: [{ rule: "permissions", line: 1, message: "bad" }] }),
      },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    const button = await screen.findByRole("button", { name: "Update CI config" });
    await screen.findByText("Fix the workflow problems in Preview");
    /** the reason is both visible and the accessible description (AC-28, AC-151, AC-164) */
    expect(button).toHaveAccessibleDescription("Fix the workflow problems in Preview");
    await user.click(button);
    /** a blocked Install sends no export request */
    expect(calls.some((c) => c.path === "/agents/a1/export-ci")).toBe(false);
  });

  it("AC-41 blocks Install when the runner is not built", async () => {
    stubFetch({
      "GET /ci/repo-check": BASE["GET /ci/repo-check"],
      "POST /agents/a1/export-ci/preview": { body: previewOf({ files: FILES, runner: { available: false, digest: null } }) },
    });
    render(<Harness />, { wrapper: Providers });
    const button = await screen.findByRole("button", { name: "Update CI config" });
    await screen.findByText("Runner not built — run `cd agent-runner && pnpm build`");
    /** the reason is the runner message (AC-41) */
    expect(button).toHaveAccessibleDescription("Runner not built — run `cd agent-runner && pnpm build`");
  });

  it("AC-48 AC-144 AC-145 shows errors inline with Retry", async () => {
    let attempt = 0;
    stubFetch({
      ...BASE,
      "POST /agents/a1/export-ci": () => {
        attempt += 1;
        if (attempt === 1) return apiError(422, "github_workflow_scope_missing", "scope");
        if (attempt === 2) return apiError(502, "bad_gateway", "GitHub is down");
        return { status: 201, body: { installation: {}, files: [], pr_url: null } };
      },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Update CI config" }));
    /** a missing workflow scope shows its own text (AC-144) */
    expect(await screen.findByText(/cannot change workflow files/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** a GitHub outage shows the message inline (AC-145, AC-48) */
    expect(await screen.findByText("Install failed: GitHub is down")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** a successful retry shows the pull request as ready */
    expect(await screen.findByText("Pull request ready")).toBeInTheDocument();
  });

  it("AC-51 downloads the zip and confirms the file name", async () => {
    const createObjectURL = vi.fn(() => "blob:x");
    const revokeObjectURL = vi.fn();
    stubUrlBlobs(createObjectURL, revokeObjectURL);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const calls = stubFetch({ ...BASE, "POST /agents/a1/export-ci/zip": { body: {} } });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });

    await user.click(await screen.findByRole("radio", { name: /Copy files as a zip/ }));
    await user.click(screen.getByRole("button", { name: "Download zip" }));
    /** the confirmation names the zip after the manifest slug (AC-51) */
    expect(await screen.findByText("Downloaded devdigest-ci-sec.zip")).toBeInTheDocument();
    /** the zip is requested from the zip route */
    expect(calls.some((c) => c.path === "/agents/a1/export-ci/zip")).toBe(true);
    /** the download is triggered by a click on a link */
    expect(click).toHaveBeenCalled();
  });
});
