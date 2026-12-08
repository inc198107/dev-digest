/* ProjectContextShowcase.tsx — the query-backed Project context components, rendered offline. */
"use client";

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { AgentContext, ContextDocumentList, ContextDocumentText } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { ContextAttachPanel, ContextStateView, DocPreviewDrawer, type ContextListQuery } from "@/components/project-context";
import { projectContextKeys } from "@/lib/hooks/project-context";
import { RepoProvider } from "@/lib/repo-context";
import contextMessages from "../../../messages/en/context.json";
import { s } from "./styles";

const REPO_ID = "showcase-repo";
const AGENT_ID = "showcase-agent";
const DOC_PATH = "docs/guide.md";

const LIST: ContextDocumentList = {
  state: "ok",
  folders: ["specs", "docs", "insights"],
  truncated: false,
  total_tokens: 2000,
  generated_at: "2026-12-05T10:00:00Z",
  documents: [
    { path: "specs/payments.md", type: "specs", tokens: 1200, status: "ok", used_by_agents: 0 },
    { path: DOC_PATH, type: "docs", tokens: 800, status: "ok", used_by_agents: 1 },
    { path: "docs/binary.md", type: "docs", tokens: null, status: "unreadable", used_by_agents: 0 },
  ],
};

const AGENT_CONTEXT: AgentContext = {
  repo_id: REPO_ID,
  total_tokens: 800,
  attached: [{ path: DOC_PATH, type: "docs", tokens: 800, status: "ok" }],
  inherited: [],
  outline: [{ type: "docs", heading: "Project docs", tokens: 800, paths: [DOC_PATH] }],
};

const DOCUMENT: ContextDocumentText = {
  path: DOC_PATH,
  type: "docs",
  tokens: 800,
  text: "# Guide\n\nHow payments are **reconciled**.\n\n- step one\n- step two",
};

/** Router stub: the components only push to the onboarding route, which the gallery never follows. */
const ROUTER = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  prefetch: () => undefined,
} as AppRouterInstance;

/** Builds a client whose cache is pre-seeded and never refetches, so nothing reaches the network. */
function createSeededClient(): QueryClient {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["repos"], [
    {
      id: REPO_ID,
      workspace_id: "showcase-workspace",
      owner: "acme",
      name: "payments-api",
      full_name: "acme/payments-api",
      default_branch: "main",
      clone_path: null,
      last_polled_at: null,
      created_by: null,
    },
  ]);
  qc.setQueryData(projectContextKeys.list(REPO_ID), LIST);
  qc.setQueryData(projectContextKeys.agent(AGENT_ID, REPO_ID), AGENT_CONTEXT);
  qc.setQueryData(projectContextKeys.document(REPO_ID, DOC_PATH), DOCUMENT);
  return qc;
}

/**
 * @param data The list the query resolves with.
 * @param overrides Query flags to change.
 * @returns A static list query.
 */
function listQuery(data: ContextDocumentList | undefined, overrides: Partial<ContextListQuery> = {}): ContextListQuery {
  return { data, isLoading: false, isError: false, error: null, refetch: () => undefined, ...overrides };
}

/**
 * Loading, error, empty and no-clone states of `ContextStateView`, the attach panel with a few rows
 * and an openable preview drawer, over a pre-seeded local query client.
 * @returns The demo block.
 */
export function ProjectContextShowcase() {
  const [qc] = React.useState(createSeededClient);
  const [preview, setPreview] = React.useState(false);

  return (
    <QueryClientProvider client={qc}>
      <AppRouterContext.Provider value={ROUTER}>
        <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
          <RepoProvider>
            <div style={s.contextRows}>
              <ContextStateView repoId={REPO_ID} noRepos={false} query={listQuery(undefined, { isLoading: true })}>
                <span />
              </ContextStateView>
              <ContextStateView
                repoId={REPO_ID}
                noRepos={false}
                query={listQuery(undefined, { isError: true, error: new Error("Server error") })}
              >
                <span />
              </ContextStateView>
              <ContextStateView repoId={REPO_ID} noRepos={false} query={listQuery({ ...LIST, documents: [] })}>
                <span />
              </ContextStateView>
              <ContextStateView
                repoId={REPO_ID}
                noRepos={false}
                query={listQuery({ ...LIST, state: "no_clone", documents: [] })}
              >
                <span />
              </ContextStateView>
            </div>
            <div style={s.contextRows}>
              <ContextAttachPanel owner={{ kind: "agent", id: AGENT_ID }} />
            </div>
            <Button kind="secondary" onClick={() => setPreview(true)}>
              Open document preview
            </Button>
            {preview && (
              <DocPreviewDrawer
                repoId={REPO_ID}
                path={DOC_PATH}
                attached
                onToggle={() => undefined}
                onClose={() => setPreview(false)}
              />
            )}
          </RepoProvider>
        </NextIntlClientProvider>
      </AppRouterContext.Provider>
    </QueryClientProvider>
  );
}
