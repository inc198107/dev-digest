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
  outline: [{ type: "docs", heading: "Project docs", tokens: 1250, paths: ["docs/b.md", "docs/inh.md"] }],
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

const REINDEX = `POST /repos/${REPO}/context/reindex`;
const SKILL_CTX = { repo_id: REPO, total_tokens: 950, attached: AGENT_CTX.attached.slice(0, 1) };

/**
 * Holds a route's responses on a gate the test opens by hand.
 * @param key The `METHOD path` handler key.
 * @returns `release` answers the oldest held request.
 */
function holdRoute(key: string) {
  const pending: ((r: Response) => void)[] = [];
  handlers[key] = () => new Promise<Response>((resolve) => pending.push(resolve));
  return { release: (status: number, body: unknown) => pending.shift()?.(json(status, body)) };
}

/** @returns The number of rescan requests sent so far. */
const reindexCalls = () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/context/reindex")).length;

describe("ContextAttachPanel rescan", () => {
  it("SPEC-04 AC-12, AC-26: offers a named Rescan button next to Resync on the agent and the skill tab", async () => {
    handlers[`GET /skills/${AGENT}/context?repo_id=${REPO}`] = () => json(200, SKILL_CTX);
    for (const kind of ["agent", "skill"] as const) {
      renderPanel(kind);
      const button = await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" });
      expect(button.tagName).toBe("BUTTON");
      expect(button).toHaveTextContent("Rescan");
      expect(button.parentElement).toBe(screen.getByRole("button", { name: "Resync" }).parentElement);
      cleanup();
    }

    repoState.repos = [{ id: "other", full_name: "acme/other" }];
    renderPanel();
    expect(await screen.findByRole("button", { name: "Rescan documents of this repo" })).toBeInTheDocument();
  });

  it("SPEC-04 AC-13: has no Rescan button for a missing clone", async () => {
    handlers[`GET /repos/${REPO}/context`] = () => json(200, { ...LIST, state: "no_clone", documents: [] });
    renderPanel();
    expect(await screen.findByText("Clone not available")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rescan/ })).not.toBeInTheDocument();
  });

  it("SPEC-04 AC-14, AC-15, AC-25: is disabled and busy in flight, sends one request and recovers after a failure", async () => {
    const gate = holdRoute(REINDEX);
    const user = renderPanel();
    const button = await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" });

    await user.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("Rescan");
    await user.click(button);
    await user.dblClick(button);
    expect(reindexCalls()).toBe(1);

    gate.release(500, { error: { code: "internal_error", message: "boom" } });
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute("aria-busy", "false");
    expect(reindexCalls()).toBe(1);
  });

  it("SPEC-04 AC-16: disables Rescan while a resync is running", async () => {
    const gate = holdRoute(`POST /repos/${REPO}/resync`);
    handlers[`GET /repos/${REPO}/index-state`] = () => json(200, { status: "full", updatedAt: "2000-01-01T00:00:00Z" });
    const user = renderPanel();
    const rescan = await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" });

    await user.click(screen.getByRole("button", { name: "Resync" }));
    const resync = await screen.findByRole("button", { name: "Resyncing…" });
    expect(resync).toBeDisabled();
    expect(rescan).toBeDisabled();
    gate.release(202, { status: "queued" });
  });

  it("SPEC-04 AC-17, AC-18, AC-22: shows the answer without a list GET and reloads attachments, previews and skill context", async () => {
    let agentLoads = 0;
    let previewLoads = 0;
    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO}`] = () => {
      agentLoads += 1;
      const status = agentLoads === 1 ? "ok" : "missing";
      return json(200, { ...AGENT_CTX, inherited: [], attached: [{ path: "docs/b.md", type: "docs", tokens: 950, status }] });
    };
    handlers[`GET /repos/${REPO}/context/document?path=docs%2Fb.md`] = () => {
      previewLoads += 1;
      return json(200, { path: "docs/b.md", type: "docs", tokens: 950, text: "# Title" });
    };
    handlers[REINDEX] = () =>
      json(200, {
        ...LIST,
        documents: [...LIST.documents, { path: "docs/new.md", type: "docs", tokens: 10, status: "ok", used_by_agents: 0 }],
      });
    const user = renderPanel();
    await user.click(await screen.findByRole("button", { name: "Preview docs/b.md" }));
    await screen.findByRole("dialog");
    await waitFor(() => expect(previewLoads).toBe(1));
    expect(screen.queryByText("missing")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rescan documents of acme/payments-api" }));
    expect(await screen.findByRole("checkbox", { name: "Attach docs/new.md" })).toBeInTheDocument();
    await waitFor(() => expect(agentLoads).toBe(2));
    await waitFor(() => expect(previewLoads).toBe(2));
    expect(await screen.findByText("missing")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "GET" && c.url.endsWith(`/repos/${REPO}/context`))).toHaveLength(1);
  });

  it("SPEC-04 AC-17, AC-18: reloads the skill context after a rescan", async () => {
    let skillLoads = 0;
    handlers[`GET /skills/${AGENT}/context?repo_id=${REPO}`] = () => {
      skillLoads += 1;
      return json(200, SKILL_CTX);
    };
    handlers[REINDEX] = () => json(200, LIST);
    const user = renderPanel("skill");
    await user.click(await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" }));
    await waitFor(() => expect(skillLoads).toBe(2));
  });

  it("SPEC-04 AC-19: announces the count in a polite live region, again for the same count, for 0 and for 1", async () => {
    const four = { ...LIST, documents: [...LIST.documents] };
    handlers[REINDEX] = () => json(200, four);
    const user = renderPanel();
    const button = await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" });
    const announced = (text: string) => screen.queryByText(text)?.closest("[role=status]") ?? null;

    await user.click(button);
    const message = await screen.findByText("Document list updated · 4 documents");
    expect(message.closest("[role=status]")).toHaveAttribute("aria-live", "polite");

    const gate = holdRoute(REINDEX);
    await user.click(button);
    expect(announced("Document list updated · 4 documents")).toBeNull();
    gate.release(200, four);
    expect(await screen.findByText("Document list updated · 4 documents")).toBeInTheDocument();

    handlers[REINDEX] = () => json(200, { ...LIST, documents: LIST.documents.slice(0, 1) });
    await user.click(button);
    expect(await screen.findByText("Document list updated · 1 document")).toBeInTheDocument();

    handlers[REINDEX] = () => json(200, { ...LIST, state: "no_clone", documents: [] });
    await user.click(button);
    const zero = await screen.findByText("Document list updated · 0 documents");
    expect(zero.closest("[role=status]")).toHaveAttribute("aria-live", "polite");
    expect(screen.queryByRole("button", { name: /Rescan/ })).not.toBeInTheDocument();
  });

  it("SPEC-04 AC-23, AC-24, AC-25: keeps the rows, toasts the error and re-enables the button on 404, 429, 500 and a network error", async () => {
    const user = renderPanel();
    const button = await screen.findByRole("button", { name: "Rescan documents of acme/payments-api" });
    const failures: [() => Response, string | RegExp][] = [
      [() => json(404, { error: { code: "not_found", message: "Repository not found" } }), "Repository not found"],
      [() => json(429, { error: { code: "internal_error", message: "Rate limit exceeded, retry in 1 minute" } }), "Rate limit exceeded, retry in 1 minute"],
      [() => json(500, { error: { code: "internal_error", message: "Scan exploded" } }), "Scan exploded"],
      [() => { throw new TypeError("Failed to fetch"); }, /Cannot reach the DevDigest engine/],
    ];
    for (const [handler, message] of failures) {
      handlers[REINDEX] = handler;
      await user.click(button);
      expect(await screen.findByText(message)).toBeInTheDocument();
      await waitFor(() => expect(button).toBeEnabled());
      expect(screen.getByRole("checkbox", { name: "Attach docs/a.md" })).toBeInTheDocument();
      expect(screen.queryByText(/Document list updated/)).not.toBeInTheDocument();
    }
    expect(mutationErrors).toHaveLength(4);
  });
});

const REPO2 = "22222222-2222-4222-8222-222222222222";
const SERIALIZES_AS = { name: "Serializes as" };

describe("ContextAttachPanel Serializes as", () => {
  it("SPEC-03 AC-28 AC-36: shows the agent block after the inherited region and keeps it while searching", async () => {
    const user = renderPanel();
    const block = await screen.findByRole("region", SERIALIZES_AS);
    const inherited = screen.getByRole("region", { name: "Inherited from skills" });
    expect(inherited.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(block).getByText("### Project docs")).toBeInTheDocument();
    expect(within(block).getByText("- docs/inh.md")).toBeInTheDocument();
    const before = block.textContent;

    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "zzz-no-match");
    expect(await screen.findByText("No documents match your search.")).toBeInTheDocument();
    expect(screen.getByRole("region", SERIALIZES_AS).textContent).toBe(before);
  });

  it("SPEC-03 AC-27: shows the block on the skill tab", async () => {
    handlers[`GET /skills/${AGENT}/context?repo_id=${REPO}`] = () =>
      json(200, {
        repo_id: REPO,
        total_tokens: 600,
        attached: [{ path: "specs/s.md", type: "specs", tokens: 600, status: "ok" }],
        outline: [{ type: "specs", heading: "Project specifications", tokens: 600, paths: ["specs/s.md"] }],
      });
    renderPanel("skill");
    const block = await screen.findByRole("region", SERIALIZES_AS);
    expect(within(block).getByText("### Project specifications")).toBeInTheDocument();
    expect(within(block).getByText("- specs/s.md")).toBeInTheDocument();
  });

  it("SPEC-03 AC-33: has no block while the attachments load or when the list or the attachments fail", async () => {
    const gate = holdRoute(`GET /agents/${AGENT}/context?repo_id=${REPO}`);
    renderPanel();
    expect(await screen.findByRole("status", { name: "Loading documents…" })).toBeInTheDocument();
    expect(screen.queryByRole("region", SERIALIZES_AS)).not.toBeInTheDocument();
    gate.release(200, AGENT_CTX);
    expect(await screen.findByRole("region", SERIALIZES_AS)).toBeInTheDocument();
    cleanup();

    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO}`] = () => json(500, { error: { code: "internal", message: "boom" } });
    renderPanel();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("region", SERIALIZES_AS)).not.toBeInTheDocument();
    cleanup();

    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO}`] = () => json(200, AGENT_CTX);
    handlers[`GET /repos/${REPO}/context`] = () => json(500, { error: { code: "internal", message: "boom" } });
    renderPanel();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("region", SERIALIZES_AS)).not.toBeInTheDocument();
  });

  it("SPEC-03 AC-34: keeps the old outline until the save answers, then shows the outline of the response", async () => {
    const put = holdRoute(`PUT /agents/${AGENT}/context`);
    const user = renderPanel();
    const box = await screen.findByRole("checkbox", { name: "Attach docs/a.md" });
    expect(within(screen.getByRole("region", SERIALIZES_AS)).getByText("≈ 1.3K tokens")).toBeInTheDocument();

    await user.click(box);
    expect(within(screen.getByRole("region", SERIALIZES_AS)).getByText("≈ 1.3K tokens")).toBeInTheDocument();
    put.release(200, {
      ...AGENT_CTX,
      outline: [{ type: "docs", heading: "Project docs", tokens: 2000, paths: ["docs/b.md", "docs/a.md", "docs/inh.md"] }],
    });
    expect(await within(screen.getByRole("region", SERIALIZES_AS)).findByText("≈ 2K tokens")).toBeInTheDocument();
    expect(within(screen.getByRole("region", SERIALIZES_AS)).getByText("- docs/a.md")).toBeInTheDocument();
  });

  it("SPEC-03 AC-34: after two quick saves the block shows the outline of the second response", async () => {
    const put = holdRoute(`PUT /agents/${AGENT}/context`);
    const user = renderPanel();
    await user.click(await screen.findByRole("checkbox", { name: "Attach docs/a.md" }));
    await user.click(screen.getByRole("button", { name: "Detach docs/gone.md" }));

    put.release(200, {
      ...AGENT_CTX,
      outline: [{ type: "docs", heading: "Project docs", tokens: 3000, paths: ["docs/first.md"] }],
    });
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2));
    expect(within(screen.getByRole("region", SERIALIZES_AS)).queryByText("≈ 3K tokens")).not.toBeInTheDocument();

    put.release(200, {
      ...AGENT_CTX,
      outline: [{ type: "docs", heading: "Project docs", tokens: 5000, paths: ["docs/second.md"] }],
    });
    expect(await within(screen.getByRole("region", SERIALIZES_AS)).findByText("≈ 5K tokens")).toBeInTheDocument();
    expect(within(screen.getByRole("region", SERIALIZES_AS)).queryByText("≈ 3K tokens")).not.toBeInTheDocument();
  });

  it("SPEC-03 AC-35: keeps the previous outline when the save is rejected", async () => {
    const put = holdRoute(`PUT /agents/${AGENT}/context`);
    const user = renderPanel();
    const box = await screen.findByRole("checkbox", { name: "Attach docs/a.md" });
    const before = screen.getByRole("region", SERIALIZES_AS).textContent;

    await user.click(box);
    put.release(422, { error: { code: "validation_error", message: "docs/a.md is not readable" } });
    await waitFor(() => expect(mutationErrors).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Attach docs/a.md" })).not.toBeChecked());
    expect(screen.getByRole("region", SERIALIZES_AS).textContent).toBe(before);
  });

  it("SPEC-03 AC-37: shows the outline of the repository chosen in the selector", async () => {
    repoState.repos = [
      { id: REPO, full_name: "acme/payments-api" },
      { id: REPO2, full_name: "acme/other" },
    ];
    handlers[`GET /repos/${REPO2}/context`] = () =>
      json(200, { ...LIST, documents: [{ path: "adr/0001.md", type: "adr", tokens: 40, status: "ok", used_by_agents: 0 }] });
    handlers[`GET /agents/${AGENT}/context?repo_id=${REPO2}`] = () =>
      json(200, {
        repo_id: REPO2,
        total_tokens: 40,
        attached: [{ path: "adr/0001.md", type: "adr", tokens: 40, status: "ok" }],
        inherited: [],
        outline: [{ type: "adr", heading: "Project adr", tokens: 40, paths: ["adr/0001.md"] }],
      });
    const user = renderPanel();
    await screen.findByRole("region", SERIALIZES_AS);

    await user.selectOptions(screen.getByRole("combobox", { name: "Repository" }), REPO2);
    const block = await waitFor(() => {
      const region = screen.getByRole("region", SERIALIZES_AS);
      expect(within(region).getByText("### Project adr")).toBeInTheDocument();
      return region;
    });
    expect(within(block).queryByText("### Project docs")).not.toBeInTheDocument();
    expect(within(block).getByText("- adr/0001.md")).toBeInTheDocument();
  });
});
