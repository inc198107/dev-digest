import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { BlastRadius, PrBriefRecord, PrBriefState, PrFile, PrIntentRecord } from "@devdigest/shared";
import briefMessages from "../../../../../../../../messages/en/brief.json";
import intentMessages from "../../../../../../../../messages/en/intent.json";
import blastMessages from "../../../../../../../../messages/en/blast.json";
import prReviewMessages from "../../../../../../../../messages/en/prReview.json";
import commonMessages from "../../../../../../../../messages/en/common.json";
import { diffTargetHref } from "../../_lib/diff-target";
import { OverviewTab } from "./OverviewTab";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const BASE = "/repos/r1/pulls/482";

const BRIEF: PrBriefRecord = {
  pr_id: "pr1",
  head_sha: "abc",
  stale: false,
  generated_at: "2026-12-05T10:00:00Z",
  model: "gpt-4.1",
  tokens_in: 800,
  tokens_out: 200,
  cost_usd: 0.01,
  missing: [],
  dropped: { risks: 0, review_focus: 0 },
  brief: {
    summary: "Adds rate limiting.",
    intent: null,
    blast: null,
    risks: {
      risks: [
        { kind: "security", title: "Auth surface touched", explanation: "e", severity: "high", file_refs: ["src/a.ts:12-18"] },
        { kind: "deps", title: "New dependency", explanation: "e", severity: "medium", file_refs: ["package.json"] },
        { kind: "perf", title: "Gone file risk", explanation: "e", severity: "low", file_refs: ["src/gone.ts:3"] },
      ],
    },
    review_focus: [
      { file: "src/config.ts", line: 12, reason: "live key committed" },
      { file: "src/missing.ts", line: 4, reason: "not in the diff" },
    ],
    history: { history: [] },
  },
};

const INTENT: PrIntentRecord = {
  pr_id: "pr1",
  intent: "Add rate limiting.",
  in_scope: ["middleware"],
  out_of_scope: ["new endpoints"],
  confidence: "high",
  sources: [],
  missing_context: [],
  model: "gpt-4.1",
  head_sha: "abc",
  tokens_in: null,
  tokens_out: null,
  cost_usd: null,
  computed_at: "2026-12-05T10:00:00Z",
  stale: false,
};

const BLAST: BlastRadius = {
  changed_symbols: [],
  downstream: [],
  summary: "none",
  totals: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: null,
  limits: { max_callers_per_symbol: 25, bfs_depth: 3 },
};

const FILES: PrFile[] = ["src/a.ts", "package.json", "src/config.ts"].map((path) => ({
  path,
  additions: 1,
  deletions: 0,
  patch: "@@ -0,0 +1 @@\n+x",
}));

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

/** Routes `fetch` to `handlers` by `METHOD path` and records every request; unknown routes answer 404. */
function installFetch() {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
      requested.push(key);
      const h = handlers[key];
      return h ? h() : json(404, { error: { code: "not_found", message: "no stub" } });
    }),
  );
}

/**
 * @param state The brief state `GET /pulls/pr1/brief` answers.
 */
const stubBrief = (state: PrBriefState) => {
  handlers["GET /pulls/pr1/brief"] = () => json(200, state);
};

/** Wires `onOpenDiff` like the page: a pushed Files changed deep-link. */
function Harness() {
  const r = useRouter();
  return (
    <OverviewTab
      prBody="The description"
      prId="pr1"
      enabled
      repoId="r1"
      repoFullName="acme/payments-api"
      headSha="abc"
      files={FILES}
      onOpenDiff={(file, line) => r.push(diffTargetHref(BASE, file, line))}
    />
  );
}

function renderOverview() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(qc);
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider
        locale="en"
        messages={{ brief: briefMessages, intent: intentMessages, blast: blastMessages, common: commonMessages, prReview: prReviewMessages }}
      >
        <Harness />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  clients = [];
  router.push.mockClear();
  router.replace.mockClear();
  handlers = {
    "GET /pulls/pr1/intent": () => json(200, INTENT),
    "GET /pulls/pr1/blast": () => json(200, BLAST),
  };
  installFetch();
});
afterEach(() => {
  cleanup();
  clients.forEach((c) => c.clear());
  vi.unstubAllGlobals();
});

/**
 * @param a First node.
 * @param b Second node.
 * @returns True when `a` comes before `b` in document order.
 */
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("OverviewTab brief", () => {
  it("lays out the stored brief in order, loads intent and blast, and sends no POST", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    renderOverview();

    const section = await screen.findByRole("region", { name: "PR Brief" });
    expect(await screen.findByText("Adds rate limiting.")).toBeInTheDocument();
    const intent = await screen.findByText("Intent");
    const risks = await screen.findByText("Risk areas");
    const blast = await screen.findByText("Blast radius");
    const focus = screen.getByRole("region", { name: "Review focus — read these first" });
    const description = screen.getByText("Description");

    expect(before(section, intent)).toBe(true);
    expect(before(intent, risks)).toBe(true);
    expect(before(risks, blast)).toBe(true);
    expect(before(blast, focus)).toBe(true);
    expect(before(focus, description)).toBe(true);
    expect(screen.getByText("Add rate limiting.")).toBeInTheDocument();
    expect(requested).toContain("GET /pulls/pr1/intent");
    expect(requested).toContain("GET /pulls/pr1/blast");
    expect(requested.filter((k) => k === "GET /pulls/pr1/brief")).toHaveLength(1);
    expect(requested.some((k) => k.startsWith("POST"))).toBe(false);
  });

  it("shows the empty section without risks or focus, then generates once and shows the brief", async () => {
    stubBrief({ brief: null, generating: false });
    handlers["POST /pulls/pr1/brief"] = () => json(200, BRIEF);
    renderOverview();

    const section = await screen.findByRole("region", { name: "PR Brief" });
    expect(await within(section).findByText("No brief yet")).toBeInTheDocument();
    expect(await screen.findByText("Add rate limiting.")).toBeInTheDocument();
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Review focus/ })).not.toBeInTheDocument();
    expect(await screen.findByText("Blast radius")).toBeInTheDocument();
    expect(before(section, screen.getByText("Description"))).toBe(true);

    await userEvent.setup().click(within(section).getByRole("button", { name: "Generate brief" }));

    expect(await screen.findByText("Auth surface touched")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Review focus/ })).toBeInTheDocument();
    expect(requested.filter((k) => k === "POST /pulls/pr1/brief")).toHaveLength(1);
    expect(requested.filter((k) => k === "GET /pulls/pr1/brief")).toHaveLength(1);
  });

  it("shows skeletons when a generation is reported without a brief, content when one is stored", async () => {
    stubBrief({ brief: null, generating: true });
    renderOverview();

    expect(await screen.findByRole("status", { name: "Generating brief" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading risk areas" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading review focus" })).toBeInTheDocument();
    cleanup();

    stubBrief({ brief: BRIEF, generating: true });
    renderOverview();
    expect(await screen.findByText("Auth surface touched")).toBeInTheDocument();
    expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Generating brief" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate brief" })).toBeDisabled();
  });

  it("pushes Files changed deep-links for focus items and risks in the loaded set", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    renderOverview();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /src\/config\.ts:12/ }));
    expect(router.push).toHaveBeenLastCalledWith(`${BASE}?tab=diff&file=src%2Fconfig.ts&line=12`);

    await user.click(screen.getByRole("button", { name: /Auth surface touched.*src\/a\.ts:12-18/ }));
    expect(router.push).toHaveBeenLastCalledWith(`${BASE}?tab=diff&file=src%2Fa.ts&line=12`);

    await user.click(screen.getByRole("button", { name: /New dependency.*package\.json/ }));
    expect(router.push).toHaveBeenLastCalledWith(`${BASE}?tab=diff&file=package.json`);
    expect(router.push).toHaveBeenCalledTimes(3);
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });

  it("shows a dismissible notice for a path outside the loaded set and does not navigate", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    renderOverview();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /src\/missing\.ts:4/ }));
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR's diff");
    await user.click(screen.getByRole("button", { name: /Gone file risk.*src\/gone\.ts:3/ }));
    expect(screen.getAllByText("File not in this PR's diff")).toHaveLength(1);
    expect(router.push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });

  it("shows Risk areas inside the Intent card while the intent is still loading", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    handlers["GET /pulls/pr1/intent"] = () => new Promise<Response>(() => undefined);
    renderOverview();

    const intentStatus = await screen.findByRole("status", { name: "Analysing the PR intent…" });
    const card = intentStatus.closest("section") as HTMLElement;
    expect(await within(card).findByText("Risk areas")).toBeInTheDocument();
    expect(within(card).getByText("Auth surface touched")).toBeInTheDocument();
  });

  it("keeps Risk areas in the Intent card when the intent fails, and shows an inline brief error with Retry", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    handlers["GET /pulls/pr1/intent"] = () => json(422, { error: { code: "x", message: "no intent" } });
    renderOverview();

    expect(await screen.findByText("Couldn't load the intent")).toBeInTheDocument();
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByText("Auth surface touched")).toBeInTheDocument();
    cleanup();

    handlers["GET /pulls/pr1/intent"] = () => json(200, INTENT);
    handlers["GET /pulls/pr1/brief"] = () => json(500, { error: { code: "boom", message: "down" } });
    renderOverview();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the brief.");
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();

    stubBrief({ brief: BRIEF, generating: false });
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument());
  });

  it("shows the verdict banner from the newest review and no banner without reviews", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    handlers["GET /pulls/pr1/reviews"] = () =>
      json(200, [
        {
          id: "rv1", pr_id: "pr1", agent_id: "a", run_id: "run1", agent_name: "Security Reviewer", kind: "review",
          verdict: "request_changes", summary: "s", score: 42, model: null, created_at: "2026-12-05T10:05:00Z",
          findings: [],
        },
      ]);
    renderOverview();
    expect(await screen.findByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    cleanup();

    handlers["GET /pulls/pr1/reviews"] = () => json(200, []);
    renderOverview();
    expect(await screen.findByText("Adds rate limiting.")).toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
  });

  it("pins the Open on GitHub link to the indexed SHA, else the brief head SHA", async () => {
    stubBrief({ brief: BRIEF, generating: false });
    handlers["GET /pulls/pr1/blast"] = () => json(200, { ...BLAST, indexed_sha: "idx999" });
    renderOverview();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /src\/missing\.ts:4/ }));
    expect(await screen.findByRole("link", { name: /Open on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/idx999/src/missing.ts#L4",
    );
    cleanup();

    handlers["GET /pulls/pr1/blast"] = () => json(200, BLAST);
    renderOverview();
    await user.click(await screen.findByRole("button", { name: /src\/missing\.ts:4/ }));
    expect(screen.getByRole("link", { name: /Open on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/blob/abc/src/missing.ts#L4",
    );
  });
});
