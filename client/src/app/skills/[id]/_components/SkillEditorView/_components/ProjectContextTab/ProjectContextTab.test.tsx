import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextDocumentList, SkillContext, SkillListItem } from "@devdigest/shared";
import contextMessages from "../../../../../../../../messages/en/context.json";
import skillsMessages from "../../../../../../../../messages/en/skills.json";
import { SKILL_TABS } from "../../constants";
import { ProjectContextTab } from "./ProjectContextTab";

const REPO = "11111111-1111-4111-8111-111111111111";

const repoState = vi.hoisted(() => ({
  repos: [] as { id: string; full_name: string }[],
  repoId: null as string | null,
  reposLoaded: true,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => repoState }));

const SKILL: SkillListItem = {
  id: "s1",
  name: "security",
  description: "Flag unsafe input handling.",
  type: "rubric",
  source: "manual",
  body: "# Security",
  enabled: true,
  version: 1,
  evidence_files: null,
  used_by: [],
};

const LIST: ContextDocumentList = {
  state: "ok",
  folders: ["docs"],
  truncated: false,
  total_tokens: 950,
  generated_at: "2026-12-05T10:00:00Z",
  documents: [{ path: "docs/b.md", type: "docs", tokens: 950, status: "ok", used_by_agents: 0 }],
};

const SKILL_CTX: SkillContext = {
  repo_id: REPO,
  total_tokens: 950,
  attached: [{ path: "docs/b.md", type: "docs", tokens: 950, status: "ok" }],
  outline: [{ type: "docs", heading: "Project docs", tokens: 950, paths: ["docs/b.md"] }],
};

const requested: string[] = [];

/**
 * @param body Response body.
 * @returns A 200 JSON response.
 */
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
  requested.length = 0;
  repoState.repos = [{ id: REPO, full_name: "acme/payments-api" }];
  repoState.repoId = REPO;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = url.replace("http://localhost:3001", "");
      requested.push(path);
      if (path === `/repos/${REPO}/context`) return ok(LIST);
      if (path === `/skills/s1/context?repo_id=${REPO}`) return ok(SKILL_CTX);
      return new Response("{}", { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProjectContextTab", () => {
  it("is registered after Config with its label and shows the skill panel for the active repo", async () => {
    const keys = SKILL_TABS.map((t) => t.key);
    expect(keys[keys.indexOf("config") + 1]).toBe("context");
    expect(skillsMessages.editor.tabs.context).toBe("Project context to use");

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
          <ProjectContextTab skill={SKILL} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("checkbox", { name: "Attach docs/b.md" })).toBeChecked();
    expect(screen.getByText("1 attached")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(requested).toContain(`/skills/s1/context?repo_id=${REPO}`);
  });
});
