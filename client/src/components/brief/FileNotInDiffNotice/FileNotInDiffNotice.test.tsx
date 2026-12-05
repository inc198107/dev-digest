import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import briefMessages from "../../../../messages/en/brief.json";
import { FileNotInDiffNotice } from "./FileNotInDiffNotice";

afterEach(cleanup);

/**
 * @param props - Notice props.
 */
function renderNotice(props: Partial<React.ComponentProps<typeof FileNotInDiffNotice>> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
      <FileNotInDiffNotice onClose={() => undefined} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("FileNotInDiffNotice", () => {
  it("links to the pinned GitHub blob safely and dismisses", async () => {
    const onClose = vi.fn();
    renderNotice({ onClose, repoFullName: "acme/api", sha: "idx123", path: "src/a b.ts", line: 7 });

    const link = screen.getByRole("link", { name: "Open on GitHub: src/a b.ts" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/blob/idx123/src/a%20b.ts#L7");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has no link without a repository", () => {
    renderNotice({ repoFullName: null, sha: "abc", path: "src/a.ts" });
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR's diff");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
