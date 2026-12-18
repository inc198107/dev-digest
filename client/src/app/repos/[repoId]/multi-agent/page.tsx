"use client";

import React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ConfigureRun } from "./_components/ConfigureRun";

/**
 * Reads the route params and renders the Configure run form. Keyed by the repo id so that a repo
 * switch resets the form (the App Router keeps this component mounted when only `[repoId]` changes).
 * @returns the form for the repo of the route
 */
function ConfigureRunRoute() {
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  return <ConfigureRun key={repoId} repoId={repoId} initialPr={search.get("pr")} initialAgents={search.get("agents")} />;
}

/**
 * Route /repos/:repoId/multi-agent (Configure run). Thin route entry.
 * @returns the Configure run page
 */
export default function MultiAgentConfigurePage() {
  return (
    <React.Suspense fallback={null}>
      <ConfigureRunRoute />
    </React.Suspense>
  );
}
