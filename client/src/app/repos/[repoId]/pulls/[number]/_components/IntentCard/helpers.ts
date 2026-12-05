import { ApiError } from "@/lib/api";

/**
 * Readable message of a failed request (config errors such as a missing OpenRouter key
 * arrive as an ApiError message).
 * @param error Any thrown value.
 * @returns The ApiError message, or null for other values.
 */
export function errorMessage(error: unknown): string | null {
  return error instanceof ApiError && error.message ? error.message : null;
}
