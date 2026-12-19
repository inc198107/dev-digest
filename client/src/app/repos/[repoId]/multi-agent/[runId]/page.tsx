"use client";

import React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { MultiAgentResults } from "./_components/MultiAgentResults";
import { parseView } from "./_components/MultiAgentResults/helpers";

/**
 * Reads the route params and `?view=` and renders the results. Keyed by the run id because the
 * App Router keeps this component mounted when only `[runId]` changes (e.g. after "Retry failed
 * agents"), which would carry the old view state over.
 * @returns the results of the run in the route
 */
function ResultsRoute() {
  const { repoId, runId } = useParams<{ repoId: string; runId: string }>();
  const search = useSearchParams();
  return <MultiAgentResults key={runId} repoId={repoId} runId={runId} initialView={parseView(search.get("view"))} />;
}

/**
 * Route /repos/:repoId/multi-agent/:runId (results of a multi-agent review). Thin route entry.
 * @returns the results page
 */
export default function MultiAgentResultsPage() {
  return (
    <React.Suspense fallback={null}>
      <ResultsRoute />
    </React.Suspense>
  );
}
