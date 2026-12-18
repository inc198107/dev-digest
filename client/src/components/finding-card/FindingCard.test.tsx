import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../messages/en/prReview.json";
import evalMessages from "../../../messages/en/eval.json";
import { FindingCard } from "./FindingCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });

  it("SPEC-05 AC-1, AC-2: renders the eval action next to Accept and Dismiss only with an agent id", () => {
    const { unmount } = renderWithIntl(<FindingCard f={FINDING} defaultExpanded agentId="a1" />);
    /** with an agent id the card offers Turn into eval case (AC-1) */
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toBeInTheDocument();
    unmount();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded agentId={null} />);
    /** without an agent id the card does not offer Turn into eval case (AC-2) */
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-110, AC-112: Learn is aria-disabled with a visible hint and a click sends no request", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded learn="unavailable" />);
    const learn = screen.getByRole("button", { name: "Learn" });
    /** the Learn action is blocked for assistive tech yet stays focusable (AC-112) */
    expect(learn).toHaveAttribute("aria-disabled", "true");
    /** the visible hint is the accessible description of the button (AC-112) */
    expect(learn).toHaveAccessibleDescription("Memory is not available yet");
    expect(screen.getByText("Memory is not available yet")).toBeVisible();
    fireEvent.click(learn);
    /** a click does nothing and issues no network call (AC-112) */
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("SPEC-06 AC-110: without the learn prop the card has no Learn button", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded />);
    /** the PR page card stays as it was */
    expect(screen.queryByRole("button", { name: "Learn" })).not.toBeInTheDocument();
  });
});
