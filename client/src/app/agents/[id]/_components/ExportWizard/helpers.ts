import { ApiError } from "@/lib/api";
import type { CiRepoCheck } from "@devdigest/shared";
import { REPO_MAX_LENGTH, REPO_PATTERN } from "./constants";

/**
 * Whether the text is a valid `owner/name`.
 * @param value Trimmed repository text.
 * @returns True when the format and length are accepted.
 */
export function isValidRepo(value: string): boolean {
  return value.length <= REPO_MAX_LENGTH && REPO_PATTERN.test(value);
}

/**
 * Reads the machine reason a 4xx answer carries in `details.reason`.
 * @param err Error of a query or mutation.
 * @returns The reason, or null when there is none.
 */
export function ciErrorReason(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const details = err.details;
  if (details && typeof details === "object" && "reason" in details) {
    const reason = (details as { reason: unknown }).reason;
    if (typeof reason === "string") return reason;
  }
  return null;
}

/** What the Target step shows for the current repository. */
export type TargetState =
  | { kind: "idle" }
  | { kind: "format" }
  | { kind: "checking" }
  | { kind: "token_missing" }
  | { kind: "not_found" }
  | { kind: "no_push" }
  | { kind: "other_agent" }
  | { kind: "failed"; message: string }
  | { kind: "update" }
  | { kind: "ready" };

/** Inputs of {@link deriveTargetState}. */
export interface TargetStateInput {
  formatError: boolean;
  /** Repository the check ran for, or null when nothing was confirmed. */
  checkedRepo: string | null;
  isPending: boolean;
  error: unknown;
  data: CiRepoCheck | undefined;
}

/**
 * Maps the repository check onto one UI state (AC-9 to AC-15, AC-145).
 * @param input Format flag and the check query result.
 * @returns The state to render.
 */
export function deriveTargetState(input: TargetStateInput): TargetState {
  if (input.formatError) return { kind: "format" };
  if (input.checkedRepo === null) return { kind: "idle" };
  if (input.error) {
    const err = input.error;
    const reason = ciErrorReason(err);
    if (reason === "github_token_missing") return { kind: "token_missing" };
    if (err instanceof ApiError && (err.status === 404 || reason === "repo_not_found")) return { kind: "not_found" };
    return { kind: "failed", message: err instanceof Error ? err.message : String(err) };
  }
  if (input.isPending || !input.data) return { kind: "checking" };
  const { data } = input;
  if (data.mode === "blocked") {
    return { kind: data.blocked_reason === "no_push" ? "no_push" : "other_agent" };
  }
  if (!data.repo.can_push) return { kind: "no_push" };
  return { kind: data.mode === "update" ? "update" : "ready" };
}

/**
 * Whether Continue may proceed from the Target step.
 * @param state State from {@link deriveTargetState}.
 * @returns True for a pushable repository.
 */
export function canContinueFromTarget(state: TargetState): boolean {
  return state.kind === "ready" || state.kind === "update";
}
