"use client";

import { useParams } from "next/navigation";
import { ProjectContextView } from "./_components/ProjectContextView";

/**
 * Route /repos/:repoId/context (Workspace → Project Context). Thin route entry: reads the repo id and
 * renders the document browser.
 * @returns The Project Context page.
 */
export default function ProjectContextPage() {
  const { repoId } = useParams<{ repoId: string }>();
  return <ProjectContextView repoId={repoId} />;
}
