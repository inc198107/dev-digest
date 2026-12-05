import { describe, it, expect } from "vitest";
import type { ContextAttachment, ContextDocument } from "@devdigest/shared";
import { attachCounts, buildRows, comparePaths, matchesQuery, nextPaths } from "./helpers";

const doc = (path: string, patch: Partial<ContextDocument> = {}): ContextDocument => ({
  path,
  type: "docs",
  tokens: 100,
  status: "ok",
  used_by_agents: 0,
  ...patch,
});
const att = (path: string, patch: Partial<ContextAttachment> = {}): ContextAttachment => ({
  path,
  type: "docs",
  tokens: 100,
  status: "ok",
  ...patch,
});

describe("project context helpers", () => {
  it("orders by code units, so upper case sorts before lower case", () => {
    expect(["b.md", "B.md", "a.md"].sort(comparePaths)).toEqual(["B.md", "a.md", "b.md"]);
  });

  it("lists attachments first in attach order, then the other documents by path", () => {
    const rows = buildRows(
      [doc("docs/c.md"), doc("docs/a.md"), doc("docs/b.md", { status: "too_large", tokens: null })],
      [att("docs/c.md"), att("docs/gone.md", { status: "missing", type: null, tokens: null })],
    );
    expect(rows.map((r) => [r.path, r.attached, r.status])).toEqual([
      ["docs/c.md", true, "ok"],
      ["docs/gone.md", true, "missing"],
      ["docs/a.md", false, "ok"],
      ["docs/b.md", false, "too_large"],
    ]);
  });

  it("counts readable own attachments, adding those beyond the cut-off to the total", () => {
    const docs = [doc("a.md"), doc("b.md")];
    const attached = [att("a.md"), att("beyond.md"), att("gone.md", { status: "missing" })];
    expect(attachCounts(docs, attached)).toEqual({ attached: 2, total: 3 });
  });

  it("matches a path ignoring case, and everything for a blank query", () => {
    expect(matchesQuery("Docs/Auth.md", "auth")).toBe(true);
    expect(matchesQuery("docs/auth.md", "zzz")).toBe(false);
    expect(matchesQuery("docs/auth.md", "  ")).toBe(true);
  });

  it("appends on attach and removes on detach", () => {
    expect(nextPaths(["a.md"], "b.md", true)).toEqual(["a.md", "b.md"]);
    expect(nextPaths(["a.md", "b.md"], "a.md", false)).toEqual(["b.md"]);
  });
});
