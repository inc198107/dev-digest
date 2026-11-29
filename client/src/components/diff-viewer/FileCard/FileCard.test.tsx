import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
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
