import { describe, it, expect } from "vitest";
import type { BlastRadius } from "@devdigest/shared";
import { callerLinkSha, canResync, isCapped, shortSha, symbolsWithoutCallers } from "./helpers";

const BLAST: BlastRadius = {
  changed_symbols: [
    { name: "a", file: "src/a.ts", kind: "function" },
    { name: "b", file: "src/b.ts", kind: "function" },
    { name: "a", file: "src/c.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "a",
      file: "src/a.ts",
      callers: [{ name: "x", file: "src/x.ts", line: 1 }],
      total_callers: 1,
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: "",
  totals: { symbols: 3, callers: 1, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: "abcdef1234567",
  limits: { max_callers_per_symbol: 5, bfs_depth: 1 },
};

describe("blast helpers", () => {
  it("lists symbols without callers by file and name, not by name alone", () => {
    expect(symbolsWithoutCallers(BLAST).map((s) => `${s.file}:${s.name}`)).toEqual(["src/b.ts:b", "src/c.ts:a"]);
  });

  it("links to the indexed sha and falls back to the head sha", () => {
    expect(callerLinkSha(BLAST, "head")).toBe("abcdef1234567");
    expect(callerLinkSha({ ...BLAST, indexed_sha: null }, "head")).toBe("head");
  });

  it("offers resync only for reasons a resync can fix", () => {
    expect(canResync("index_partial")).toBe(true);
    expect(canResync("no_data")).toBe(true);
    expect(canResync("index_failed")).toBe(true);
    expect(canResync("flag_off")).toBe(false);
    expect(canResync("repo_too_large")).toBe(false);
    expect(canResync(null)).toBe(false);
  });

  it("detects a capped group and shortens a sha", () => {
    const group = BLAST.downstream[0]!;
    expect(isCapped(group)).toBe(false);
    expect(isCapped({ ...group, total_callers: 9 })).toBe(true);
    expect(shortSha("abcdef1234567")).toBe("abcdef1");
  });
});
