import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import blastMessages from "../../../../../../../../messages/en/blast.json";
import { BlastRadiusCard } from "./BlastRadiusCard";

const mocks = vi.hoisted(() => ({
  usePrBlast: vi.fn(),
  useBlastResync: vi.fn(),
}));

vi.mock("@/lib/hooks/blast", () => ({
  usePrBlast: mocks.usePrBlast,
  useBlastResync: mocks.useBlastResync,
}));

afterEach(cleanup);

const HEAD_SHA = "headsha000";
const INDEXED_SHA = "abcdef1234567890";

const FULL: BlastRadius = {
  changed_symbols: [
    { name: "rateLimit", file: "src/lib/rate.ts", kind: "function" },
    { name: "parseId", file: "src/lib/ids.ts", kind: "function" },
    { name: "unused", file: "src/lib/unused.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "rateLimit",
      file: "src/lib/rate.ts",
      callers: [
        { name: "publicItems", file: "src/api/public/index.ts", line: 23 },
        { name: "adminItems", file: "src/api/admin/index.ts", line: 7 },
      ],
      total_callers: 2,
      endpoints_affected: ["GET /api/public/items"],
      crons_affected: ["nightly-cleanup"],
    },
    {
      symbol: "parseId",
      file: "src/lib/ids.ts",
      callers: [{ name: "loadUser", file: "src/users.ts", line: 41 }],
      total_callers: 1,
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: "3 changed symbols",
  totals: { symbols: 3, callers: 3, endpoints: 1, crons: 1 },
  degraded: false,
  reason: null,
  indexed_sha: INDEXED_SHA,
  limits: { max_callers_per_symbol: 25, bfs_depth: 3 },
};

/**
 * @param data Blast map the query returns.
 * @param extra Extra query fields (isError, refetch...).
 */
function mockQuery(data: BlastRadius | undefined, extra: Record<string, unknown> = {}) {
  mocks.usePrBlast.mockReturnValue({ data, isError: false, isLoading: false, refetch: vi.fn(), ...extra });
}

const start = vi.fn();

/**
 * @param repoFullName Repo used for GitHub links; null renders plain text.
 */
function renderCard(repoFullName: string | null = "o/r") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: blastMessages }}>
      <BlastRadiusCard prId="pr1" repoId="repo1" repoFullName={repoFullName} headSha={HEAD_SHA} enabled />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useBlastResync.mockReturnValue({
    start,
    isPending: false,
    isWaiting: false,
    isError: false,
    timedOut: false,
  });
});

describe("BlastRadiusCard", () => {
  it("shows a loading skeleton while the map loads", () => {
    mockQuery(undefined, { isLoading: true });
    renderCard();
    expect(screen.getByRole("status", { name: "Loading blast radius" })).toBeInTheDocument();
  });

  it("shows an error with a retry that refetches", () => {
    const refetch = vi.fn();
    mockQuery(undefined, { isError: true, error: new Error("boom"), refetch });
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the blast radius");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("shows the four totals from the response", () => {
    mockQuery(FULL);
    renderCard();
    expect(screen.getByRole("listitem", { name: "3 symbols" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "3 callers" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "1 endpoint" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "1 cron/job" })).toBeInTheDocument();
    expect(screen.getByText("Indexed at abcdef1")).toBeInTheDocument();
  });

  it("keeps the server order of symbols and lists their caller counts", () => {
    mockQuery(FULL);
    renderCard();
    const rows = screen.getAllByRole("button", { name: /^Collapse / });
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("rateLimit()"),
      expect.stringContaining("parseId()"),
    ]);
    expect(within(rows[0]!).getByText("2 callers")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("1 caller")).toBeInTheDocument();
  });

  it("links callers to the indexed sha on GitHub in a new tab", () => {
    mockQuery(FULL);
    renderCard();
    const link = screen.getByRole("link", { name: "Open src/api/public/index.ts:23 on GitHub" });
    expect(link).toHaveAttribute("href", `https://github.com/o/r/blob/${INDEXED_SHA}/src/api/public/index.ts#L23`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("src/api/public/index.ts:23");
    expect(screen.getByText("publicItems")).toBeInTheDocument();
  });

  it("falls back to the PR head sha when there is no indexed sha", () => {
    mockQuery({ ...FULL, indexed_sha: null });
    renderCard();
    expect(screen.getByRole("link", { name: /src\/users\.ts:41/ })).toHaveAttribute(
      "href",
      `https://github.com/o/r/blob/${HEAD_SHA}/src/users.ts#L41`,
    );
    expect(screen.queryByText(/Indexed at/)).not.toBeInTheDocument();
  });

  it("renders callers as plain text when the repo name is unknown", () => {
    mockQuery(FULL);
    renderCard(null);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("src/api/public/index.ts:23")).toBeInTheDocument();
  });

  it("puts endpoints and cron jobs in separate groups under their symbol", () => {
    mockQuery(FULL);
    renderCard();
    const endpoints = screen.getByRole("list", { name: "Endpoints" });
    const crons = screen.getByRole("list", { name: "Cron/jobs" });
    expect(within(endpoints).getByText("GET /api/public/items")).toBeInTheDocument();
    expect(within(crons).getByText("nightly-cleanup")).toBeInTheDocument();
    expect(within(endpoints).queryByText("nightly-cleanup")).not.toBeInTheDocument();
  });

  it("collapses and expands a symbol", () => {
    mockQuery(FULL);
    renderCard();
    const toggle = screen.getByRole("button", { name: "Collapse rateLimit()" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("src/api/admin/index.ts:7")).toBeInTheDocument();

    fireEvent.click(toggle);
    const collapsed = screen.getByRole("button", { name: "Expand rateLimit()" });
    expect(collapsed).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("src/api/admin/index.ts:7")).not.toBeInTheDocument();
  });

  it("expands only the first groups by default", () => {
    const group = FULL.downstream[0]!;
    const many = Array.from({ length: 5 }, (_, i) => ({ ...group, symbol: `fn${i}` }));
    mockQuery({ ...FULL, downstream: many });
    renderCard();
    const states = many.map((g) =>
      screen.getByRole("button", { name: new RegExp(`${g.symbol}\\(\\)`) }).getAttribute("aria-expanded"),
    );
    expect(states).toEqual(["true", "true", "true", "false", "false"]);
  });

  it("shows how many callers were cut off", () => {
    const group = { ...FULL.downstream[0]!, total_callers: 37 };
    mockQuery({ ...FULL, downstream: [group] });
    renderCard();
    expect(screen.getByText("2 of 37 callers")).toBeInTheDocument();
  });

  it("lists symbols without callers in a folded row", () => {
    mockQuery(FULL);
    renderCard();
    const toggle = screen.getByRole("button", { name: "1 symbol without callers" });
    expect(screen.queryByText(/src\/lib\/unused\.ts/)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText(/src\/lib\/unused\.ts/)).toBeInTheDocument();
  });

  it("uses the singular word when a total is 1", () => {
    mockQuery({ ...FULL, totals: { symbols: 1, callers: 1, endpoints: 1, crons: 1 } });
    renderCard();
    for (const name of ["1 symbol", "1 caller", "1 endpoint", "1 cron/job"]) {
      expect(screen.getByRole("listitem", { name })).toBeInTheDocument();
    }
  });

  it("explains that nothing calls the changed symbols", () => {
    mockQuery({
      ...FULL,
      downstream: [],
      totals: { symbols: 3, callers: 0, endpoints: 0, crons: 0 },
    });
    renderCard();
    expect(screen.getByText("3 changed symbols, no downstream callers found.")).toBeInTheDocument();
  });

  it("explains that the pull request changes no symbols", () => {
    mockQuery({
      ...FULL,
      changed_symbols: [],
      downstream: [],
      totals: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
    });
    renderCard();
    expect(screen.getByText("No changed symbols were found in this pull request.")).toBeInTheDocument();
  });

  it("shows the incomplete-index badge with a resync button that starts a resync", () => {
    mockQuery({ ...FULL, degraded: true, reason: "index_partial" });
    renderCard();
    expect(screen.getByText("Incomplete index")).toBeInTheDocument();
    expect(screen.getByText(/only partly built/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resync index" }));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("shows the badge without a resync button when the flag is off", () => {
    mockQuery({ ...FULL, degraded: true, reason: "flag_off" });
    renderCard();
    expect(screen.getByText("Incomplete index")).toBeInTheDocument();
    expect(screen.getByText(/turned off/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync index" })).not.toBeInTheDocument();
  });

  it("prints the limits the server applied", () => {
    mockQuery(FULL);
    renderCard();
    expect(
      screen.getByText("Top 25 callers per symbol · endpoints and cron jobs within 3 import hops"),
    ).toBeInTheDocument();
  });
});

describe("BlastRadiusCard graph view", () => {
  it("defaults to the tree and switches to the graph with aria-pressed", () => {
    mockQuery(FULL);
    renderCard();
    const tree = screen.getByRole("button", { name: /^tree$/i });
    const graph = screen.getByRole("button", { name: /^graph$/i });
    expect(tree).toHaveAttribute("aria-pressed", "true");
    expect(graph).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("img", { name: "Blast radius graph" })).not.toBeInTheDocument();

    fireEvent.click(graph);
    expect(graph).toHaveAttribute("aria-pressed", "true");
    expect(tree).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Collapse / })).not.toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "3 symbols" })).toBeInTheDocument();

    fireEvent.click(tree);
    expect(screen.getByRole("button", { name: /^Collapse rateLimit/ })).toBeInTheDocument();
  });

  it("draws one node per symbol, distinct caller, endpoint and cron", () => {
    const shared: BlastRadius = {
      ...FULL,
      downstream: [
        FULL.downstream[0]!,
        {
          symbol: "parseId",
          file: "src/lib/ids.ts",
          callers: [
            { name: "publicItems", file: "src/api/public/index.ts", line: 30 },
            { name: "loadUser", file: "src/users.ts", line: 41 },
          ],
          total_callers: 2,
          endpoints_affected: ["GET /api/public/items"],
          crons_affected: [],
        },
      ],
    };
    mockQuery(shared);
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /^graph$/i }));
    const kinds = (kind: string) =>
      Array.from(document.querySelectorAll(`[data-node-kind="${kind}"]`)).map((n) => n.querySelector("title")?.textContent);
    expect(kinds("symbol")).toEqual(["rateLimit()", "parseId()"]);
    expect(kinds("caller").sort()).toEqual(["adminItems", "loadUser", "publicItems"]);
    expect(kinds("endpoint")).toEqual(["GET /api/public/items"]);
    expect(kinds("cron")).toEqual(["nightly-cleanup"]);
    expect(screen.getByRole("list", { name: "Graph legend" })).toBeInTheDocument();
  });

  it("shows the empty text when nothing is downstream", () => {
    mockQuery({ ...FULL, downstream: [] });
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /^graph$/i }));
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Blast radius graph" })).not.toBeInTheDocument();
  });
});
