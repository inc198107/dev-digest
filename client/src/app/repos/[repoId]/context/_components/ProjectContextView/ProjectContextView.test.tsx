import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocument, ContextDocumentList } from "@devdigest/shared";
import contextMessages from "../../../../../../../messages/en/context.json";
import commonMessages from "../../../../../../../messages/en/common.json";

const state = vi.hoisted(() => ({
  repos: [{ id: "r1", name: "payments-api", full_name: "acme/payments-api" }] as unknown[],
  reposLoaded: true,
  notFound: false,
  list: undefined as unknown,
  listStatus: { isLoading: false, isError: false },
  refetch: vi.fn(),
  doc: { data: undefined as unknown, isLoading: false, isError: false },
  docPath: undefined as string | null | undefined,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: state.repos[0] ?? null, repos: state.repos, reposLoaded: state.reposLoaded }),
  useRepoNotFound: () => state.notFound,
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocuments: () => ({
    data: state.list,
    ...state.listStatus,
    error: null,
    refetch: state.refetch,
  }),
  useContextDocument: (_repo: string, path: string | null) => {
    state.docPath = path;
    return state.doc;
  },
  useContextResync: () => ({ start: vi.fn(), isPending: false, isWaiting: false, timedOut: false }),
}));

import { ProjectContextView } from "./ProjectContextView";

const NOW = new Date("2026-12-05T12:00:00Z");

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
 * @param repoId Route repo id.
 * @returns The rendered page.
 */
function renderView(repoId = "r1") {
  return render(
    <NextIntlClientProvider
      locale="en"
      now={NOW}
      messages={{ context: contextMessages, common: commonMessages }}
    >
      <ProjectContextView repoId={repoId} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  state.repos = [{ id: "r1", name: "payments-api", full_name: "acme/payments-api" }];
  state.reposLoaded = true;
  state.notFound = false;
  state.listStatus = { isLoading: false, isError: false };
  state.doc = { data: undefined, isLoading: false, isError: false };
  state.list = list([
    doc({ path: "docs/guide.md", type: "docs", tokens: 800, used_by_agents: 1 }),
    doc({ path: "specs/a.md" }),
    doc({ path: "specs/big.md", tokens: null, status: "too_large", used_by_agents: 3 }),
    doc({ path: "specs/bin.md", tokens: null, status: "unreadable", used_by_agents: 0 }),
  ]);
});
afterEach(cleanup);

describe("ProjectContextView", () => {
  it("lists documents with labels, filters by path, previews a document and shows the footer", async () => {
    const user = userEvent.setup();
    state.doc = { data: { path: "specs/a.md", type: "specs", tokens: 1200, text: "# Hello\n\n<script>x</script>" }, isLoading: false, isError: false };
    renderView();

    expect(screen.getByRole("heading", { name: "Project Context" })).toBeInTheDocument();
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
    expect(within(panel).getByRole("heading", { name: "Hello" })).toBeInTheDocument();
    expect(panel.querySelector("script")).toBeNull();
    expect(state.docPath).toBe("specs/a.md");
  });

  it("shows only a reason, type and usage for too large and unreadable documents", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: /specs\/big\.md/ }));
    let panel = screen.getByRole("region", { name: "specs/big.md" });
    expect(within(panel).getByText("Preview unavailable: too large")).toBeInTheDocument();
    expect(within(panel).getByText("Used by 3 agents")).toBeInTheDocument();
    expect(within(panel).queryByText(/tokens/)).not.toBeInTheDocument();
    expect(state.docPath).toBeNull();

    await user.click(screen.getByRole("button", { name: /specs\/bin\.md/ }));
    panel = screen.getByRole("region", { name: "specs/bin.md" });
    expect(within(panel).getByText("Preview unavailable: not UTF-8")).toBeInTheDocument();
    expect(within(panel).getByText("Used by 0 agents")).toBeInTheDocument();
  });

  it("shows the empty state, the truncated notice and hides the footer", () => {
    state.list = list([], { folders: ["specs", "docs"] });
    renderView();
    expect(screen.getByText("No documents found in specs/, docs/")).toBeInTheDocument();
    expect(screen.getByText("Resync")).toBeInTheDocument();
    expect(screen.queryByText(/tokens total/)).not.toBeInTheDocument();
    cleanup();

    state.list = list([doc({})], { truncated: true });
    renderView();
    expect(screen.getByText("List truncated: showing 1 document.")).toBeInTheDocument();
  });

  it("shows loading, error with Retry, and no clone", async () => {
    const user = userEvent.setup();
    state.list = undefined;
    state.listStatus = { isLoading: true, isError: false };
    renderView();
    expect(screen.getByRole("status", { name: "Loading documents…" })).toBeInTheDocument();
    cleanup();

    state.listStatus = { isLoading: false, isError: true };
    renderView();
    expect(screen.getByText("Couldn’t load documents")).toBeInTheDocument();
    expect(screen.queryByText(/tokens total/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(state.refetch).toHaveBeenCalled();
    cleanup();

    state.listStatus = { isLoading: false, isError: false };
    state.list = list([], { state: "no_clone" });
    renderView();
    expect(screen.getByText("Clone not available")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the no-repo states for the placeholder id, an unknown repo and an empty workspace", () => {
    renderView("_");
    expect(screen.getByText(commonMessages.repoNotFound.title)).toBeInTheDocument();
    cleanup();

    state.notFound = true;
    renderView("gone");
    expect(screen.getByText(commonMessages.repoNotFound.title)).toBeInTheDocument();
    cleanup();

    state.notFound = false;
    state.repos = [];
    state.list = undefined;
    renderView();
    expect(screen.getByText("No repository connected")).toBeInTheDocument();
  });
});
