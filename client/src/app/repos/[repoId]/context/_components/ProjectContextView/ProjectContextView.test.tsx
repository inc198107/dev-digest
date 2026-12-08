import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextDocument, ContextDocumentList, ContextDocumentText } from "@devdigest/shared";
import contextMessages from "../../../../../../../messages/en/context.json";
import commonMessages from "../../../../../../../messages/en/common.json";

const repoState = vi.hoisted(() => ({
  repos: [{ id: "r1", name: "payments-api", full_name: "acme/payments-api" }] as unknown[],
  reposLoaded: true,
  notFound: false,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    activeRepo: repoState.repos[0] ?? null,
    repos: repoState.repos,
    reposLoaded: repoState.reposLoaded,
  }),
  useRepoNotFound: () => repoState.notFound,
}));

import { ProjectContextView } from "./ProjectContextView";

const NOW = new Date("2026-12-05T12:00:00Z");
const LIST_URL = "GET /repos/r1/context";

/**
 * @param path Repo-relative document path.
 * @returns The `METHOD path?query` key of the document text request.
 */
const docUrl = (path: string) => `GET /repos/r1/context/document?path=${encodeURIComponent(path)}`;

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let handlers: Record<string, () => Response | Promise<Response>>;
let requested: string[];
let clients: QueryClient[];

/** Routes `fetch` to `handlers` by `METHOD path?query` and records every request. */
function installFetch() {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      requested.push(key);
      const handler = handlers[key];
      return handler ? await handler() : json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
}

/**
 * @param patch Fields to override.
 * @returns A document list entry.
 */
function doc(patch: Partial<ContextDocument>): ContextDocument {
  return { path: "specs/a.md", type: "specs", tokens: 1200, status: "ok", used_by_agents: 2, ...patch };
}

/**
 * @param documents Documents of the list.
 * @param patch Fields to override.
 * @returns A list response.
 */
function list(documents: ContextDocument[], patch: Partial<ContextDocumentList> = {}): ContextDocumentList {
  return {
    state: "ok",
    folders: ["specs", "docs"],
    documents,
    truncated: false,
    total_tokens: 3400,
    generated_at: "2026-12-05T09:00:00Z",
    ...patch,
  };
}

/**
 * Renders the page with the real project-context hooks over the stubbed `fetch`.
 * @param repoId Route repo id.
 * @returns The rendered page.
 */
function renderView(repoId = "r1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(qc);
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider
        locale="en"
        now={NOW}
        messages={{ context: contextMessages, common: commonMessages }}
      >
        <ProjectContextView repoId={repoId} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/** @returns Whether any document-text request was sent. */
const documentRequested = () => requested.some((r) => r.includes("/context/document"));

beforeEach(() => {
  clients = [];
  repoState.repos = [{ id: "r1", name: "payments-api", full_name: "acme/payments-api" }];
  repoState.reposLoaded = true;
  repoState.notFound = false;
  handlers = {
    [LIST_URL]: () =>
      json(
        200,
        list([
          doc({ path: "docs/guide.md", type: "docs", tokens: 800, used_by_agents: 1 }),
          doc({ path: "specs/a.md" }),
          doc({ path: "specs/big.md", tokens: null, status: "too_large", used_by_agents: 3 }),
          doc({ path: "specs/bin.md", tokens: null, status: "unreadable", used_by_agents: 0 }),
        ]),
      ),
  };
  installFetch();
});
afterEach(() => {
  cleanup();
  for (const qc of clients) qc.clear();
  vi.unstubAllGlobals();
});

describe("ProjectContextView", () => {
  it("lists documents with labels, filters by path, previews a document and shows the footer", async () => {
    const user = userEvent.setup();
    const text: ContextDocumentText = {
      path: "specs/a.md",
      type: "specs",
      tokens: 1200,
      text: "# Hello\n\n<script>x</script>",
    };
    handlers[docUrl("specs/a.md")] = () => json(200, text);
    renderView();

    expect(screen.getByRole("heading", { name: "Project Context" })).toBeInTheDocument();
    await screen.findByRole("button", { name: /docs\/guide\.md/ });
    const items = screen.getAllByRole("button", { pressed: false });
    expect(items.map((b) => b.textContent)).toEqual([
      expect.stringContaining("docs/guide.md"),
      expect.stringContaining("specs/a.md"),
      expect.stringContaining("specs/big.md"),
      expect.stringContaining("specs/bin.md"),
    ]);
    expect(items[1]).toHaveTextContent("1.2K");
    expect(items[2]).toHaveTextContent("too large");
    expect(items[3]).toHaveTextContent("unreadable");
    expect(screen.getByText("Select a document to preview it.")).toBeInTheDocument();
    expect(screen.getByText(/4 documents · ≈ 3.4K tokens total · refreshed 3 hours ago/)).toBeInTheDocument();
    expect(screen.queryByText(/chunks|indexed|coverage/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Search documents"), "SPECS/A");
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(1);
    await user.clear(screen.getByLabelText("Search documents"));
    await user.type(screen.getByLabelText("Search documents"), "zzz");
    expect(screen.getByText("No documents match your search.")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Search documents"));

    await user.click(screen.getByRole("button", { name: /specs\/a\.md/ }));
    const panel = screen.getByRole("region", { name: "specs/a.md" });
    expect(within(panel).getByText("1.2K tokens")).toBeInTheDocument();
    expect(within(panel).getByText("Used by 2 agents")).toBeInTheDocument();
    expect(await within(panel).findByRole("heading", { name: "Hello" })).toBeInTheDocument();
    expect(panel.querySelector("script")).toBeNull();
  });

  it("shows only a reason, type and usage for too large and unreadable documents, without loading their text", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(await screen.findByRole("button", { name: /specs\/big\.md/ }));
    let panel = screen.getByRole("region", { name: "specs/big.md" });
    expect(within(panel).getByText("Preview unavailable: too large")).toBeInTheDocument();
    expect(within(panel).getByText("Used by 3 agents")).toBeInTheDocument();
    expect(within(panel).queryByText(/tokens/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /specs\/bin\.md/ }));
    panel = screen.getByRole("region", { name: "specs/bin.md" });
    expect(within(panel).getByText("Preview unavailable: not UTF-8")).toBeInTheDocument();
    expect(within(panel).getByText("Used by 0 agents")).toBeInTheDocument();
    expect(documentRequested()).toBe(false);
  });

  it("shows the empty state, the truncated notice and hides the footer", async () => {
    handlers[LIST_URL] = () => json(200, list([], { folders: ["specs", "docs"] }));
    renderView();
    expect(await screen.findByText("No documents found in specs/, docs/")).toBeInTheDocument();
    expect(screen.getByText("Resync")).toBeInTheDocument();
    expect(screen.queryByText(/tokens total/)).not.toBeInTheDocument();
    cleanup();

    handlers[LIST_URL] = () => json(200, list([doc({})], { truncated: true }));
    renderView();
    expect(await screen.findByText("List truncated: showing 1 document.")).toBeInTheDocument();
  });

  it("shows loading, then an error whose Retry loads the list, and no clone", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    handlers[LIST_URL] = () =>
      new Promise<Response>((resolve) => {
        release = () => resolve(json(200, list([doc({})])));
      });
    renderView();
    expect(await screen.findByRole("status", { name: "Loading documents…" })).toBeInTheDocument();
    release();
    expect(await screen.findByRole("button", { name: /specs\/a\.md/ })).toBeInTheDocument();
    cleanup();

    let failing = true;
    handlers[LIST_URL] = () =>
      failing ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, list([doc({})]));
    renderView();
    expect(await screen.findByText("Couldn’t load documents")).toBeInTheDocument();
    expect(screen.queryByText(/tokens total/)).not.toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("button", { name: /specs\/a\.md/ })).toBeInTheDocument();
    cleanup();

    handlers[LIST_URL] = () => json(200, list([], { state: "no_clone" }));
    renderView();
    expect(await screen.findByText("Clone not available")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the no-repo states for the placeholder id, an unknown repo and an empty workspace", async () => {
    renderView("_");
    expect(screen.getByText(commonMessages.repoNotFound.title)).toBeInTheDocument();
    cleanup();

    repoState.notFound = true;
    renderView("gone");
    expect(screen.getByText(commonMessages.repoNotFound.title)).toBeInTheDocument();
    expect(requested.filter((r) => r.includes("/context"))).toEqual([]);
    cleanup();

    repoState.notFound = false;
    repoState.repos = [];
    renderView();
    expect(await screen.findByText("No repository connected")).toBeInTheDocument();
  });
});

describe("ProjectContextView rescan", () => {
  const REINDEX = "POST /repos/r1/context/reindex";
  const RESCAN_NAME = "Rescan documents of acme/payments-api";

  it("SPEC-04 AC-12: shows Rescan next to Resync", async () => {
    renderView();
    const rescan = await screen.findByRole("button", { name: RESCAN_NAME });
    expect(rescan.parentElement).toBe(screen.getByRole("button", { name: "Resync" }).parentElement);
  });

  it("SPEC-04 AC-13: hides Rescan when the clone is missing", async () => {
    handlers[LIST_URL] = () => json(200, list([], { state: "no_clone" }));
    renderView();
    expect(await screen.findByText("Clone not available")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rescan/ })).not.toBeInTheDocument();
  });

  it("SPEC-04 AC-17, AC-20, AC-21: lists the new document from the answer without a second list GET and refreshes the footer", async () => {
    const user = userEvent.setup();
    handlers[REINDEX] = () =>
      json(
        200,
        list([doc({ path: "docs/new.md", type: "docs", tokens: 50 }), doc({ path: "specs/a.md" })], {
          total_tokens: 1250,
          generated_at: "2026-12-05T12:00:00Z",
        }),
      );
    renderView();
    expect(await screen.findByText(/refreshed 3 hours ago/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /docs\/new\.md/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: RESCAN_NAME }));
    expect(await screen.findByRole("button", { name: /docs\/new\.md/ })).toBeInTheDocument();
    expect(await screen.findByText(/2 documents · ≈ 1.3K tokens total · refreshed just now/)).toBeInTheDocument();
    expect(requested.filter((r) => r === LIST_URL)).toHaveLength(1);
    expect(requested.filter((r) => r === REINDEX)).toHaveLength(1);
  });

  it("SPEC-04 AC-23: keeps the list when the rescan fails", async () => {
    const user = userEvent.setup();
    handlers[REINDEX] = () => json(500, { error: { code: "internal_error", message: "boom" } });
    renderView();
    await user.click(await screen.findByRole("button", { name: RESCAN_NAME }));
    await waitFor(() => expect(requested).toContain(REINDEX));
    await waitFor(() => expect(screen.getByRole("button", { name: RESCAN_NAME })).toBeEnabled());
    expect(screen.getByRole("button", { name: /docs\/guide\.md/ })).toBeInTheDocument();
    expect(screen.getByText(/refreshed 3 hours ago/)).toBeInTheDocument();
  });
});
