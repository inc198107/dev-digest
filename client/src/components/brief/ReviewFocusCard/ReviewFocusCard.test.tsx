import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import briefMessages from "../../../../messages/en/brief.json";
import { ReviewFocusCard } from "./ReviewFocusCard";

afterEach(cleanup);

/**
 * @param items - Items to show; null for the skeleton.
 * @param onOpen - Click handler.
 */
function renderCard(items: ReviewFocusItem[] | null, onOpen = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
      <ReviewFocusCard items={items} onOpen={onOpen} />
    </NextIntlClientProvider>,
  );
}

describe("ReviewFocusCard", () => {
  it("shows badge, items in model order as path:line — reason, and opens an item", async () => {
    const onOpen = vi.fn();
    renderCard(
      [
        { file: "src/z.ts", line: 9, reason: "second alphabetically, first in model order" },
        { file: "src/a.ts", line: 12, reason: "<i>plain</i> text" },
      ],
      onOpen,
    );

    const region = screen.getByRole("region", { name: "Review focus — read these first" });
    expect(within(region).getByText("2")).toBeInTheDocument();
    const buttons = within(region).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "▸src/z.ts:9— second alphabetically, first in model order",
      "▸src/a.ts:12— <i>plain</i> text",
    ]);

    await userEvent.setup().click(screen.getByRole("button", { name: /src\/a\.ts:12/ }));
    expect(onOpen).toHaveBeenCalledWith("src/a.ts", 12);
  });

  it("shows the empty text with a zero badge, and the skeleton", () => {
    renderCard([]);
    expect(screen.getByText("No review focus items.")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    cleanup();
    renderCard(null);
    expect(screen.getByRole("status", { name: "Loading review focus" })).toBeInTheDocument();
  });
});
