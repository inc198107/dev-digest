import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../messages/en/eval.json";
import { EvalRunConfirmDialog } from "./EvalRunConfirmDialog";

interface Call {
  key: string;
  body: unknown;
}

let calls: Call[];
let handlers: Record<string, () => Response>;

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  handlers = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * @param lastKnownCostUsd Cost shown in the hint.
 * @returns The close spy.
 */
function renderDialog(lastKnownCostUsd: number | null = 0.12) {
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalRunConfirmDialog agentId="a1" activeCount={3} lastKnownCostUsd={lastKnownCostUsd} onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

describe("EvalRunConfirmDialog", () => {
  it("SPEC-05 AC-53 AC-54 shows the count and the last cost, then starts a run without case ids and closes", async () => {
    const user = userEvent.setup();
    handlers["POST /agents/a1/eval-runs"] = () => json(202, { id: "r1", agent_id: "a1" });
    const onClose = renderDialog();

    /** the dialog states how many active cases will run and the minimum LLM calls (AC-53) */
    expect(screen.getByRole("dialog", { name: "Run eval" })).toHaveTextContent("Run 3 active cases · at least 3 LLM calls");
    /** the last known run cost is shown as a hint (AC-53) */
    expect(screen.getByText("Last eval run cost: $0.12")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Run" }));

    /** a successful start closes the dialog (AC-53) */
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const start = calls.find((c) => c.key === "POST /agents/a1/eval-runs");
    /** the dialog closed after a start request was actually sent */
    expect(start).toBeDefined();
    /** the start carries no case ids, so every active case runs (AC-54) */
    expect(start?.body).toBeUndefined();
  });

  it("SPEC-05 AC-53 hides the cost hint when no cost is known", () => {
    renderDialog(null);

    /** no cost hint is shown when no cost is known (AC-53) */
    expect(screen.queryByText(/Last eval run cost/)).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-66 AC-141 a config_error shows its message and a link to the API key settings; the dialog stays open", async () => {
    const user = userEvent.setup();
    handlers["POST /agents/a1/eval-runs"] = () =>
      json(422, { error: { code: "config_error", message: "No OpenRouter key configured" } });
    const onClose = renderDialog();

    await user.click(screen.getByRole("button", { name: "Run" }));

    const alert = await screen.findByRole("alert");
    /** the server's config_error message is shown to the user (AC-66) */
    expect(alert).toHaveTextContent("No OpenRouter key configured");
    /** the user gets a link to the API key settings to fix the missing key (AC-66) */
    expect(screen.getByRole("link", { name: "Settings → API Keys" })).toHaveAttribute("href", "/settings/api-keys");
    /** the dialog stays open so the error can be read (AC-66) */
    expect(onClose).not.toHaveBeenCalled();
  });

  it("SPEC-05 AC-141 AC-146 another 4xx stays inline without a settings link, and Escape closes", async () => {
    const user = userEvent.setup();
    handlers["POST /agents/a1/eval-runs"] = () => json(409, { error: { code: "conflict", message: "A run is already in progress" } });
    const onClose = renderDialog();

    await user.click(screen.getByRole("button", { name: "Run" }));

    /** a non-config 4xx message is shown inline instead of a toast (AC-141) */
    expect(await screen.findByRole("alert")).toHaveTextContent("A run is already in progress");
    /** only config_error offers the settings link (AC-141) */
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    /** Escape closes the dialog (AC-146) */
    expect(onClose).toHaveBeenCalled();
  });
});
