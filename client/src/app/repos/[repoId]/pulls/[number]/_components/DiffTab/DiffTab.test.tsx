import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import shellMessages from "../../../../../../../../messages/en/shell.json";

const state: { reviews: ReviewRecord[]; smart: SmartDiffResponse | undefined } = {
  reviews: [],
  smart: undefined,
};

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  usePrReviews: () => ({ data: state.reviews }),
  useSmartDiff: () => ({ data: state.smart }),
  useCreatePrComment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useFindingAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { DiffTab } from "./DiffTab";

afterEach(cleanup);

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

/** Mounts the tab with intl messages for the tab and the viewer. */
function mount() {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, shell: shellMessages }}>
      <DiffTab prId="pr1" filesCount={5} files={files} />
    </NextIntlClientProvider>,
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
    expect(screen.getAllByText("1 files")).toHaveLength(5);
    const all = screen.getAllByRole("button", { name: /files$/ });
    expect(all.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Core"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Wiring"),
      expect.stringContaining("Docs"),
      expect.stringContaining("Boilerplate"),
    ]);
  });

  it("collapses docs and boilerplate until their header is clicked", () => {
    state.smart = smart;
    mount();
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Docs/ }));
    expect(screen.getByText("README.md")).toBeInTheDocument();
  });

  it("renders files in GitHub order in Original order", () => {
    state.smart = smart;
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    const rendered = [...document.body.textContent!.matchAll(/(src\/[\w.]+|README\.md|pnpm-lock\.yaml)/g)]
      .map((m) => m[1])
      .filter((p, i, a) => a.indexOf(p) === i);
    expect(rendered).toEqual([...paths].reverse());
  });

  it("shows the empty-state note when there is no review", () => {
    state.smart = smart;
    state.reviews = [];
    mount();
    expect(screen.getByText(/No review yet/)).toBeInTheDocument();
  });
});
