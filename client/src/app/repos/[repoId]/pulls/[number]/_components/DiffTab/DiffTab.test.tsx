import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import shellMessages from "../../../../../../../../messages/en/shell.json";
import briefMessages from "../../../../../../../../messages/en/brief.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

const state: { reviews: ReviewRecord[]; smart: SmartDiffResponse | undefined } = {
  reviews: [],
  smart: undefined,
};

const mutate = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  usePrReviews: () => ({ data: state.reviews }),
  useSmartDiff: () => ({ data: state.smart }),
  useCreatePrComment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useFindingAction: () => ({ mutate, isPending: false }),
}));

import { DiffTab } from "./DiffTab";

afterEach(cleanup);
beforeEach(() => {
  mutate.mockClear();
  state.reviews = [];
});

const paths = ["src/core.ts", "src/core.test.ts", "src/index.ts", "README.md", "pnpm-lock.yaml"];
const files: PrFile[] = [...paths].reverse().map((path) => ({
  path,
  additions: 1,
  deletions: 0,
  patch: "@@ -0,0 +1 @@\n+x",
}));
const role = (r: string, p: string) => ({
  role: r,
  files: [{ path: p, additions: 1, deletions: 0, finding_lines: [] as number[] }],
});
const smart = {
  groups: [
    role("core", "src/core.ts"),
    role("tests", "src/core.test.ts"),
    role("wiring", "src/index.ts"),
    role("docs", "README.md"),
    role("boilerplate", "pnpm-lock.yaml"),
  ],
  split_suggestion: { too_big: false, total_lines: 5, proposed_splits: [] },
} as SmartDiffResponse;

/** Builds a review of one agent carrying the given findings. */
function reviewWith(findings: FindingRecord[]): ReviewRecord {
  return {
    id: "rv1",
    pr_id: "pr1",
    agent_id: "a1",
    run_id: null,
    kind: "review",
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: "2026-01-01",
    findings,
  } as unknown as ReviewRecord;
}

/** Mounts the tab with intl messages for the tab and the viewer. */
function mount(target: { file: string; line: number | null } | null = null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider
        locale="en"
        messages={{ prReview: messages, shell: shellMessages, brief: briefMessages, eval: evalMessages }}
      >
        <DiffTab prId="pr1" filesCount={5} files={files} target={target} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("DiffTab", () => {
  it("renders the five group headers in order with file counts", () => {
    state.smart = smart;
    mount();
    const headers = screen.getAllByRole("button", { expanded: true }).concat(
      screen.getAllByRole("button", { expanded: false }),
    );
    const labels = headers.map((h) => h.textContent ?? "");
    const order = ["Core", "Tests", "Wiring", "Docs", "Boilerplate"].map((l) =>
      labels.findIndex((x) => x.includes(l)),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(screen.getAllByText("1 file")).toHaveLength(5);
    const all = screen.getAllByRole("button", { name: /file$/ });
    expect(all.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Core"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Wiring"),
      expect.stringContaining("Docs"),
      expect.stringContaining("Boilerplate"),
    ]);
  });

  it("collapses docs and boilerplate until their header is clicked", async () => {
    state.smart = smart;
    const user = userEvent.setup();
    mount();
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Docs/ }));
    expect(await screen.findByText("README.md")).toBeInTheDocument();
  });

  it("renders files in GitHub order in Original order", async () => {
    state.smart = smart;
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Original order" }));
    const rendered = [...document.body.textContent!.matchAll(/(src\/[\w.]+|README\.md|pnpm-lock\.yaml)/g)]
      .map((m) => m[1])
      .filter((p, i, a) => a.indexOf(p) === i);
    expect(rendered).toEqual([...paths].reverse());
  });

  it("opens the collapsed docs group and card for a target file", () => {
    state.smart = smart;
    Element.prototype.scrollIntoView = vi.fn();
    mount({ file: "README.md", line: 1 });
    expect(screen.getByText("README.md")).toBeInTheDocument();
    const header = screen.getByText("README.md").closest('[role="button"]')!;
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(within(header.parentElement!).getByText("x")).toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    expect(screen.queryByText(/not in this PR/)).not.toBeInTheDocument();
  });

  it("opens the target card in Original order too", async () => {
    state.smart = smart;
    Element.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();
    mount({ file: "pnpm-lock.yaml", line: null });
    await user.click(screen.getByRole("button", { name: "Original order" }));
    const header = screen.getByText("pnpm-lock.yaml").closest('[role="button"]')!;
    expect(header).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a message above the list for a file outside the diff", () => {
    state.smart = smart;
    mount({ file: "nope/missing.ts", line: 4 });
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
  });

  it("shows the empty-state note when there is no review", () => {
    state.smart = smart;
    state.reviews = [];
    mount();
    expect(screen.getByText(/No review yet/)).toBeInTheDocument();
  });

  it("restores the grouped view when going back to Smart order", async () => {
    state.smart = smart;
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.queryByRole("button", { name: /Core/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Smart order" }));
    expect(await screen.findByRole("button", { name: /Core/ })).toBeInTheDocument();
    expect(screen.getByText(/grouped by role/)).toBeInTheDocument();
  });

  it("shows the files-with-findings counter on a group with finding lines", () => {
    state.smart = {
      ...smart,
      groups: [
        {
          role: "core",
          files: [{ path: "src/core.ts", additions: 1, deletions: 0, finding_lines: [1] }],
        },
      ],
    } as SmartDiffResponse;
    state.reviews = [reviewWith([])];
    mount();
    expect(screen.getByLabelText("1 file with findings")).toHaveTextContent("1");
  });

  it("SPEC-05 AC-1: sends accept and dismiss and shows the eval action for a finding card shown in the diff", async () => {
    state.smart = smart;
    const user = userEvent.setup();
    state.reviews = [
      reviewWith([
        {
          id: "f1",
          severity: "WARNING",
          category: "bug",
          title: "Bad",
          file: "src/core.ts",
          start_line: 1,
          end_line: 1,
          rationale: "r",
          confidence: 0.9,
          review_id: "rv1",
          accepted_at: null,
          dismissed_at: null,
        } as FindingRecord,
      ]),
    ];
    mount();
    /** an undecided finding in the diff cannot be turned into an eval case yet (AC-3) */
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: /Accept/ }));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "accept", prId: "pr1" });
    await user.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "dismiss", prId: "pr1" });
  });
});
