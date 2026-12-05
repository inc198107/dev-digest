import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { DiffViewer } from "..";
import type { DiffAnnotation, DiffAnnotationsApi } from "..";
import type { PrFile } from "../../../lib/types";
import shellMessages from "../../../../messages/en/shell.json";

afterEach(cleanup);

const files: PrFile[] = [
  {
    path: "src/config.ts",
    additions: 2,
    deletions: 1,
    patch: "@@ -1,2 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;",
  },
  { path: "src/other.ts", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+x" },
];

/** Builds an annotation whose card is a text node `card-<id>`. */
function ann(id: string, key: string): DiffAnnotation {
  return { id, key, color: "var(--crit)", label: `cap-${id}`, render: () => <p>card-{id}</p> };
}

const matched = ann("m", "RIGHT:3");
const orphan = ann("o", "RIGHT:99");

/** Mounts the viewer with annotations for src/config.ts only. */
function mount(api: Partial<DiffAnnotationsApi> = {}, defaultOpen?: (p: string) => boolean) {
  const annotations: DiffAnnotationsApi = {
    forFile: (p) => (p === "src/config.ts" ? [matched, orphan] : []),
    visible: true,
    unmatchedLabel: "Elsewhere",
    ...api,
  };
  render(
    <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
      <DiffViewer files={files} annotations={annotations} defaultOpen={defaultOpen} />
    </NextIntlClientProvider>
  );
}

/** Mounts the viewer with a deep-link target. */
function mountTarget(
  target: { file: string; line: number | null },
  defaultOpen?: (p: string) => boolean,
) {
  render(
    <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
      <DiffViewer files={files} target={target} defaultOpen={defaultOpen} />
    </NextIntlClientProvider>
  );
}

describe("FileCard deep-link target", () => {
  const scroll = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens a collapsed card, frames it, scrolls to the line and drops the highlight after 1.7 s", () => {
    mountTarget({ file: "src/config.ts", line: 3 }, () => false);

    expect(screen.getByText("const c = 4;")).toBeInTheDocument();
    const row = document.querySelector('[data-diff-line="RIGHT:3"]') as HTMLElement;
    expect(row).toHaveTextContent("const c = 4;");
    expect(document.querySelector('[data-diff-line="RIGHT:2"]')).toHaveTextContent("const b = 3;");
    const card = screen.getByText("src/config.ts").closest('[role="button"]')!.parentElement!;
    expect(card.style.border).toContain("var(--accent)");
    const other = screen.getByText("src/other.ts").closest('[role="button"]')!.parentElement!;
    expect(other.style.border).not.toContain("var(--accent)");

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(row);
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    expect(row.style.outline).toContain("var(--accent)");

    act(() => {
      vi.advanceTimersByTime(1700);
    });
    expect(row.style.outline).toBe("");
  });

  it("scrolls to the card when the line is missing or not given", () => {
    mountTarget({ file: "src/config.ts", line: 99 });
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(
      screen.getByText("src/config.ts").closest('[role="button"]')!.parentElement,
    );
  });

  it("expands a card larger than 200 lines", () => {
    const big: PrFile[] = [
      { path: "big.ts", additions: 300, deletions: 0, patch: "@@ -0,0 +1 @@\n+only" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
        <DiffViewer files={big} target={{ file: "big.ts", line: 1 }} />
      </NextIntlClientProvider>
    );
    expect(screen.getByText("only")).toBeInTheDocument();
  });
});

describe("FileCard header keyboard", () => {
  it("toggles on Enter and Space and reports aria-expanded", async () => {
    const user = userEvent.setup();
    mount();
    const header = screen.getByText("src/other.ts").closest('[role="button"]') as HTMLElement;
    expect(header).toHaveAttribute("aria-expanded", "true");
    header.focus();
    await user.keyboard("{Enter}");
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("x")).not.toBeInTheDocument();
    await user.keyboard(" ");
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("x")).toBeInTheDocument();
  });
});

describe("FileCard annotations", () => {
  it("shows the card under its line, a dot only on annotated files, and unmatched ones at the end", () => {
    mount();

    const line = screen.getByText("const c = 4;").closest("div")!.parentElement!;
    expect(within(line).getByText("card-m")).toBeInTheDocument();
    expect(within(line).getByText("cap-m")).toBeInTheDocument();

    expect(screen.getAllByTestId("file-annotation-dot")).toHaveLength(1);

    expect(screen.getByText("Elsewhere")).toBeInTheDocument();
    expect(screen.getByText("card-o")).toBeInTheDocument();
    expect(screen.queryByText("cap-o")).not.toBeInTheDocument();
  });

  it("hides cards, captions and the unmatched block when not visible but keeps the dot", () => {
    mount({ visible: false });

    expect(screen.queryByText("card-m")).not.toBeInTheDocument();
    expect(screen.queryByText("cap-m")).not.toBeInTheDocument();
    expect(screen.queryByText("card-o")).not.toBeInTheDocument();
    expect(screen.queryByText("Elsewhere")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("file-annotation-dot")).toHaveLength(1);
  });

  it("renders collapsed when defaultOpen returns false", () => {
    mount({}, (p) => p !== "src/config.ts");

    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.queryByText("const c = 4;")).not.toBeInTheDocument();
    expect(screen.getByText("x")).toBeInTheDocument();
  });
});
