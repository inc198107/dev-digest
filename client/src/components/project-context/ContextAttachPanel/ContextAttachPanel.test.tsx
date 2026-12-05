import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentContext, ContextDocumentList } from "@devdigest/shared";
import { ToastProvider, notify } from "@/lib/toast";
import messages from "../../../../messages/en/context.json";
import { ContextAttachPanel } from "./ContextAttachPanel";

const REPO = "11111111-1111-4111-8111-111111111111";
const AGENT = "agent-1";

const push = vi.hoisted(() => vi.fn());
const repoState = vi.hoisted(() => ({
  repos: [] as { id: string; full_name: string }[],
  repoId: null as string | null,
  reposLoaded: true,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => repoState }));

const LIST: ContextDocumentList = {
  state: "ok",
  folders: ["specs", "docs", "insights"],
  truncated: false,
  total_tokens: 2200,
  generated_at: "2026-12-05T10:00:00Z",
  documents: [
    { path: "docs/a.md", type: "docs", tokens: 1200, status: "ok", used_by_agents: 0 },
    { path: "docs/b.md", type: "docs", tokens: 950, status: "ok", used_by_agents: 1 },
    { path: "docs/c.md", type: "docs", tokens: null, status: "unreadable", used_by_agents: 0 },
    { path: "specs/big.md", type: "specs", tokens: null, status: "too_large", used_by_agents: 0 },
  ],
};

const AGENT_CTX: AgentContext = {
  repo_id: REPO,
  total_tokens: 4500,
  attached: [
    { path: "docs/b.md", type: "docs", tokens: 950, status: "ok" },
    { path: "docs/gone.md", type: null, tokens: null, status: "missing" },
  ],
  inherited: [{ path: "docs/inh.md", type: "docs", tokens: 300, status: "ok", skill_id: "s1", skill_name: "security" }],
};

interface Call {
  url: string;
  method: string;
  body: unknown;
}

let calls: Call[];
let handlers: Record<string, (init?: RequestInit) => Response | Promise<Response>>;
let mutationErrors: Error[];

/**
 * @param status HTTP status.
 * @param json Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Routes `fetch` to `handlers` by `METHOD path` and records every call. */
function installFetch() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const path = url.replace("http://localhost:3001", "");
      const handler = handlers[`${method} ${path}`];
      return handler ? await handler(init) : json(404, { error: { code: "not_found", message: `no stub for ${method} ${path}` } });
    }),
  );
}

/**
 * @param kind Owner kind to render the panel for.
 * @returns The user-event instance.
 */
function renderPanel(kind: "agent" | "skill" = "agent") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({
      onError: (e) => {
        mutationErrors.push(e as Error);
        notify.error(e.message);
      },
    }),
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <NextIntlClientProvider locale="en" messages={{ context: messages }}>
          <ContextAttachPanel owner={{ kind, id: AGENT }} />
        </NextIntlClientProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return user;
}

beforeEach(() => {
  mutationErrors = [];
  push.mockReset();
  repoState.repos = [{ id: REPO, full_name: "acme/payments-api" }];
  repoState.repoId = REPO;
  repoState.reposLoaded = true;
  handlers = {
    [`GET /repos/${REPO}/context`]: () => json(200, LIST),
    [`GET /agents/${AGENT}/context?repo_id=${REPO}`]: () => json(200, AGENT_CTX),
  };
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ContextAttachPanel", () => {
  it("lists attached rows first with text states, counts, inherited rows and the soft-cap warning", async () => {
    const user = renderPanel();

    expect(screen.getByRole("status", { name: "Loading documents…" })).toBeInTheDocument();
    expect(await screen.findByRole("checkbox", { name: "Attach docs/b.md" })).toBeChecked();

    const boxes = screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));
    expect(boxes).toEqual([
      "Attach docs/b.md",
      "Attach docs/gone.md",
      "Attach docs/a.md",
      "Attach docs/c.md",
      "Attach specs/big.md",
    ]);
    expect(screen.getByRole("checkbox", { name: "Attach docs/a.md" }).tagName).toBe("INPUT");
    expect(screen.getByText("1 of 4 attached")).toBeInTheDocument();
    expect(screen.getByText("1.2K")).toBeInTheDocument();
    expect(screen.getByText("950")).toBeInTheDocument();

    expect(screen.getByText("missing")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Detach docs/gone.md" })).toBeInTheDocument();
    expect(screen.getByText("unreadable")).toBeInTheDocument();
    expect(screen.getByText("too large")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Attach specs/big.md" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Preview specs/big.md" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Preview docs/c.md" })).toBeDisabled();

    const goneRow = screen.getByText("docs/gone.md").parentElement as HTMLElement;
    expect(within(goneRow).queryByText("docs")).not.toBeInTheDocument();

    const inherited = screen.getByRole("region", { name: "Inherited from skills" });
    expect(within(inherited).getByText("docs/inh.md")).toBeInTheDocument();
    expect(within(inherited).getByText("via security")).toBeInTheDocument();
    expect(within(inherited).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(inherited).queryByRole("button")).not.toBeInTheDocument();

    expect(screen.getByText("≈ 4.5K tokens")).toBeInTheDocument();
    expect(screen.getByText("over 4K soft cap")).toBeInTheDocument();
    expect(screen.getByText(/appear after Resync/)).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "A.MD");
    expect(screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"))).toEqual(["Attach docs/a.md"]);
    expect(screen.getByRole("checkbox", { name: "Attach docs/a.md" })).not.toBeChecked();
  });

  it("saves a check at once as the last entry, rolls back a rejected save and detaches a missing row", async () => {
    let reject = true;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    handlers[`PUT /agents/${AGENT}/context`] = async (init) => {
      if (reject) await gate;
      const body = JSON.parse(String(init?.body)) as { paths: string[] };
      if (reject) return json(422, { error: { code: "validation_error", message: "docs/a.md is not readable" } });
      return json(200, {
        ...AGENT_CTX,
        attached: body.paths.map((path) => ({ path, type: "docs", tokens: 100, status: "ok" })),
      });
    };
    const user = renderPanel();
    const box = await screen.findByRole("checkbox", { name: "Attach docs/a.md" });

    await user.click(box);
    expect(box).toBeChecked();
    release();
    await waitFor(() => expect(mutationErrors).toHaveLength(1));
    expect(mutationErrors[0]?.message).toBe("docs/a.md is not readable");
    expect(await screen.findByText("docs/a.md is not readable")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Attach docs/a.md" })).not.toBeChecked());
    const first = calls.find((c) => c.method === "PUT");
    expect(first?.body).toEqual({ repo_id: REPO, paths: ["docs/b.md", "docs/gone.md", "docs/a.md"] });

    reject = false;
    await user.click(screen.getByRole("button", { name: "Detach docs/gone.md" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "PUT")[1]?.body).toEqual({ repo_id: REPO, paths: ["docs/b.md"] });
    await waitFor(() => expect(screen.queryByText("docs/gone.md")).not.toBeInTheDocument());
  });

  it("previews a document as text-only markdown, shows the attach state and closes on Escape", async () => {
    handlers[`GET /repos/${REPO}/context/document?path=docs%2Fb.md`] = () =>
      json(200, { path: "docs/b.md", type: "docs", tokens: 950, text: "# Title\n\n<b>raw</b> html" });
    const user = renderPanel();
    await user.click(await screen.findByRole("button", { name: "Preview docs/b.md" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Title")).toBeInTheDocument();
    expect(within(dialog).getByText(/<b>raw<\/b>/)).toBeInTheDocument();
    expect(dialog.querySelector("b")).toBeNull();
    expect(within(dialog).getByText("950 tokens")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Attached" })).toBeInTheDocument();
    expect(dialog).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the skill header and note, without inherited rows", async () => {
    handlers[`GET /skills/${AGENT}/context?repo_id=${REPO}`] = () =>
      json(200, { repo_id: REPO, total_tokens: 950, attached: AGENT_CTX.attached.slice(0, 1) });
    renderPanel("skill");
    expect(await screen.findByText("1 attached")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(screen.getByText("≈ 950 tokens")).toBeInTheDocument();
    expect(screen.queryByText("over 4K soft cap")).not.toBeInTheDocument();
    expect(screen.queryByText("Inherited from skills")).not.toBeInTheDocument();
  });
});

describe("ContextAttachPanel states", () => {
  it("shows an inline error with Retry for a 5xx and recovers", async () => {
    let fail = true;
    handlers[`GET /repos/${REPO}/context`] = () =>
      fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, LIST);
    const user = renderPanel();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load documents");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("checkbox", { name: "Attach docs/a.md" })).toBeInTheDocument();
  });

  it("offers adding a repo when the workspace has none", async () => {
    repoState.repos = [];
    repoState.repoId = null;
    const user = renderPanel();
    expect(await screen.findByText("No repository connected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add a repository" }));
    expect(push).toHaveBeenCalledWith("/onboarding");
  });

  it("shows text only for a missing clone, without Resync", async () => {
    handlers[`GET /repos/${REPO}/context`] = () => json(200, { ...LIST, state: "no_clone", documents: [] });
    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO}`] = () => json(200, { ...AGENT_CTX, attached: [], inherited: [] });
    renderPanel();
    expect(await screen.findByText("Clone not available")).toBeInTheDocument();
    expect(screen.getByText(/clone appears after the repo is refreshed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Resync/ })).not.toBeInTheDocument();
  });

  it("names the configured folders when nothing matches", async () => {
    handlers[`GET /repos/${REPO}/context`] = () => json(200, { ...LIST, documents: [] });
    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO}`] = () => json(200, { ...AGENT_CTX, attached: [], inherited: [] });
    renderPanel();
    expect(await screen.findByText("No documents found in specs/, docs/, insights/")).toBeInTheDocument();
  });

  it("announces a truncated list and starts a resync from the hint", async () => {
    handlers[`GET /repos/${REPO}/context`] = () => json(200, { ...LIST, truncated: true });
    handlers[`POST /repos/${REPO}/resync`] = () => json(202, { status: "queued" });
    handlers[`GET /repos/${REPO}/index-state`] = () => json(200, { status: "full", updatedAt: "2000-01-01T00:00:00Z" });
    const user = renderPanel();
    expect(await screen.findByText("List truncated: showing 4 documents.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resync" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/resync"))).toBe(true));
    expect(await screen.findByRole("button", { name: "Resyncing…" })).toBeInTheDocument();
  });
});
