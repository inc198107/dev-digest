import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefRecord, ReviewRecord } from "@devdigest/shared";
import briefMessages from "../../../../messages/en/brief.json";
import prReviewMessages from "../../../../messages/en/prReview.json";
import { BriefSection } from "./BriefSection";

afterEach(cleanup);

const RECORD: PrBriefRecord = {
  pr_id: "pr1",
  head_sha: "abc",
  stale: false,
  generated_at: "2026-12-05T10:00:00Z",
  model: "gpt-4.1",
  tokens_in: 8200,
  tokens_out: 1300,
  cost_usd: 0.014,
  missing: [],
  dropped: { risks: 0, review_focus: 0 },
  brief: {
    summary: "Adds rate limiting.",
    intent: null,
    blast: null,
    risks: { risks: [] },
    review_focus: [],
    history: { history: [] },
  },
};

interface Over {
  record?: PrBriefRecord | null;
  isLoading?: boolean;
  isError?: boolean;
  generating?: boolean;
  onGenerate?: () => void;
  onRetry?: () => void;
  review?: ReviewRecord | null;
}

/**
 * @param over - Props overriding the "stored brief, idle" defaults.
 */
function renderSection(over: Over = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages, prReview: prReviewMessages }}>
      <BriefSection
        record={RECORD}
        isLoading={false}
        isError={false}
        generating={false}
        onGenerate={() => undefined}
        onRetry={() => undefined}
        {...over}
      />
    </NextIntlClientProvider>,
  );
}

const finding = (severity: string, dismissed_at: string | null) =>
  ({ id: severity + String(dismissed_at), severity, dismissed_at }) as unknown as ReviewRecord["findings"][number];

const REVIEW: ReviewRecord = {
  id: "rv1",
  pr_id: "pr1",
  agent_id: "a1",
  run_id: "run1",
  agent_name: "Security Reviewer",
  kind: "review",
  verdict: "request_changes",
  summary: "review summary",
  score: 42,
  model: null,
  created_at: "2026-12-05T10:05:00Z",
  findings: [finding("CRITICAL", null), finding("CRITICAL", "2026-12-05T11:00:00Z"), finding("WARNING", null)],
};

describe("BriefSection", () => {
  it("shows the verdict banner with the brief summary, open blockers, agent, score and the refresh action", async () => {
    const onGenerate = vi.fn();
    renderSection({ record: { ...RECORD, stale: true }, review: REVIEW, onGenerate });

    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText(/3 findings · 1 blockers/)).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getAllByText("Adds rate limiting.")).toHaveLength(1);
    expect(screen.queryByText("review summary")).not.toBeInTheDocument();
    expect(screen.getByText("Outdated: new commits since this brief")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Regenerate brief" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("falls back to the plain brief without a review, with a null verdict, or without a stored brief", () => {
    renderSection({ review: null });
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument();
    cleanup();
    renderSection({ review: { ...REVIEW, verdict: null } });
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    cleanup();
    renderSection({ record: null, review: REVIEW });
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.getByText("No brief yet")).toBeInTheDocument();
  });

  it("shows the empty state and generates on click", async () => {
    const onGenerate = vi.fn();
    renderSection({ record: null, onGenerate });

    expect(screen.getByRole("region", { name: "PR Brief" })).toBeInTheDocument();
    expect(screen.getByText("No brief yet")).toBeInTheDocument();
    expect(screen.getByText("Generate a Why+Risk brief for this PR.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Regenerate brief" })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Generate brief" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("shows a labelled skeleton while the first brief is generating or loading", () => {
    renderSection({ record: null, generating: true });
    expect(screen.getByRole("status", { name: "Generating brief" })).toBeInTheDocument();
    expect(screen.queryByText("No brief yet")).not.toBeInTheDocument();
    expect(screen.queryByText("Generate a Why+Risk brief for this PR.")).not.toBeInTheDocument();
    const generate = screen.getByRole("button", { name: "Generate brief" });
    expect(generate).toBeDisabled();
    expect(generate.querySelector("svg")).not.toBeNull();
    cleanup();

    renderSection({ record: null, isLoading: true });
    expect(screen.getByRole("status", { name: "Loading brief" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
  });

  it("shows summary as plain text, notes, removed plural, footer and a working refresh", async () => {
    const onGenerate = vi.fn();
    renderSection({
      record: {
        ...RECORD,
        stale: true,
        missing: ["No linked issue was found.", "Blast radius unavailable."],
        dropped: { risks: 1, review_focus: 0 },
        brief: { ...RECORD.brief, summary: "<b>x</b> and **y**" },
      },
      onGenerate,
    });

    expect(screen.getByText("<b>x</b> and **y**")).toBeInTheDocument();
    expect(screen.queryByText("x", { selector: "b" })).not.toBeInTheDocument();
    expect(screen.getByText("No linked issue was found.")).toBeInTheDocument();
    expect(screen.getByText("Blast radius unavailable.")).toBeInTheDocument();
    expect(screen.getByText(/^1 item removed: file not in this PR/)).toBeInTheDocument();
    expect(screen.getByText("Outdated: new commits since this brief")).toBeInTheDocument();
    expect(screen.getByText("Model gpt-4.1")).toBeInTheDocument();
    expect(screen.getByText("8.2K→1.3K")).toBeInTheDocument();
    expect(screen.getByText("Cost $0.014")).toBeInTheDocument();
    expect(screen.getByText(/^Generated /)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Regenerate brief" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("pluralizes removed items, drops cost when null, and hides notes and Outdated when absent", () => {
    renderSection({
      record: { ...RECORD, cost_usd: null, dropped: { risks: 1, review_focus: 1 } },
    });
    expect(screen.getByText(/^2 items removed/)).toBeInTheDocument();
    expect(screen.getByText("8.2K→1.3K")).toBeInTheDocument();
    expect(screen.queryByText(/^Cost /)).not.toBeInTheDocument();
    expect(screen.queryByText(/Outdated/)).not.toBeInTheDocument();
    expect(screen.queryByText(/removed: file/)).toBeInTheDocument();
  });

  it("keeps the brief visible and disables refresh while regenerating", () => {
    renderSection({ generating: true });
    expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate brief" })).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows an inline error with Retry when the load failed", async () => {
    const onRetry = vi.fn();
    renderSection({ record: null, isError: true, onRetry });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the brief.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
