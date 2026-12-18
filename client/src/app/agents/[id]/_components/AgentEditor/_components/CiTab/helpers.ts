import type { AgentCiState, CiInstallationView } from "@devdigest/shared";
import { workflowFileUrl } from "@/components/ci-runs";

/**
 * Number of installations whose workflow is merged and running.
 * @param installations Installation views of the agent.
 * @returns The count of `active` installations.
 */
export function activeCount(installations: readonly CiInstallationView[]): number {
  return installations.filter((i) => i.status === "active").length;
}

/**
 * Repositories whose installation is known to be out of date (never when the runner is unknown).
 * @param installations Installation views of the agent.
 * @returns `owner/name` of every out-of-date installation.
 */
export function outdatedRepos(installations: readonly CiInstallationView[]): string[] {
  return installations.filter((i) => i.up_to_date === false).map((i) => i.repo);
}

/**
 * Message key (under `ci.tab`) of the reason an agent cannot be exported, or null when it can.
 * @param state CI state of the agent.
 * @returns `agentDisabled`, `providerNotSupported` or null.
 */
export function disabledReasonKey(state: Pick<AgentCiState, "exportable" | "not_exportable_reason">): "agentDisabled" | "providerNotSupported" | null {
  if (state.exportable) return null;
  return state.not_exportable_reason === "provider_not_supported" ? "providerNotSupported" : "agentDisabled";
}

/**
 * Link to the workflow file of an installation: on the CI branch until the PR is merged, then on the base branch.
 * @param installation The installation view.
 * @returns The GitHub URL of the workflow file.
 */
export function installationWorkflowUrl(installation: Pick<CiInstallationView, "repo" | "status" | "branch" | "base_branch">): string {
  return workflowFileUrl(installation.repo, installation.status === "pending" ? installation.branch : installation.base_branch);
}

/**
 * Next index of a radio group after an arrow key, wrapping around.
 * @param key The pressed key.
 * @param index Current index.
 * @param length Number of options.
 * @returns The new index, or null when the key does not move the selection.
 */
export function arrowTarget(key: string, index: number, length: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + length) % length;
  return null;
}
