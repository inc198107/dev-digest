import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../messages/en/agents.json";
import contextMessages from "../../../../../../messages/en/context.json";
import evalMessages from "../../../../../../messages/en/eval.json";
import { ToastProvider } from "../../../../../lib/toast";

const REPO = "11111111-1111-4111-8111-111111111111";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/agents/ag1",
  useSearchParams: () => new URLSearchParams("tab=evals"),
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: REPO, full_name: "acme/payments-api" }], repoId: REPO, reposLoaded: true }),
}));

// Mock the data hooks so the editor renders without a network/query client.
vi.mock("../../../../../lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useProviderModels: () => ({ data: [{ id: "gpt-4.1", provider: "openai" }] }),
}));

import { AgentEditor } from "./AgentEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });

  it("lists Context right after Skills, hides Config and mounts the panel on the active repo", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ state: "ok", folders: [], truncated: false, total_tokens: 0, documents: [] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, context: contextMessages }}>
          <ToastProvider>
            <AgentEditor agent={AGENT} tab="context" onTab={() => {}} />
          </ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const known = ["Config", "Skills", "Context", "Evals", "Stats", "CI"];
    const labels = screen
      .getAllByRole("button")
      .map((el) => el.textContent?.trim() ?? "")
      .filter((l) => known.includes(l));
    expect(labels.indexOf("Context")).toBe(labels.indexOf("Skills") + 1);
    expect(screen.getByRole("heading", { name: "Project context" })).toBeInTheDocument();
    expect(screen.getByText("Configuration")).not.toBeVisible();
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c: unknown[]) => String(c[0]).includes(`/repos/${REPO}/context`))).toBe(true),
    );
  });

  it("SPEC-05 AC-22 lists Evals right after Context and mounts the Evals tab for ?tab=evals", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      const body = path.endsWith("/eval-runs")
        ? { runs: [], headline: null, previous: null, deltas: null, trend: [], last_known_cost_usd: null }
        : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, eval: evalMessages }}>
          <ToastProvider>
            <AgentEditor agent={AGENT} tab="evals" onTab={() => {}} />
          </ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const known = ["Config", "Skills", "Context", "Evals", "Stats", "CI"];
    const labels = screen
      .getAllByRole("button")
      .map((el) => el.textContent?.trim() ?? "")
      .filter((l) => known.includes(l));
    /** the Evals tab sits directly after Context in the tab bar */
    expect(labels.indexOf("Evals")).toBe(labels.indexOf("Context") + 1);
    /** the Evals tab replaces the Config content, which is hidden */
    expect(screen.getByText("Configuration")).not.toBeVisible();
    /** the Evals tab shows its content, including the Run all evals action */
    expect(await screen.findByRole("button", { name: "Run all evals" })).toBeInTheDocument();
    /** opening the Evals tab loads the eval cases of this agent */
    expect(fetchMock.mock.calls.some((c: unknown[]) => String(c[0]).includes("/agents/ag1/eval-cases"))).toBe(true);
  });
});
