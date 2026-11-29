import { ApiError } from "@/lib/api";

const RELATIVE_UNITS: ReadonlyArray<{ unit: Intl.RelativeTimeFormatUnit; ms: number }> = [
  { unit: "day", ms: 86_400_000 },
  { unit: "hour", ms: 3_600_000 },
  { unit: "minute", ms: 60_000 },
];

/**
 * Format an ISO timestamp relative to now ("5 minutes ago"); falls back to the raw string
 * when it does not parse.
 * @param iso ISO-8601 timestamp.
 * @param now Current time in epoch ms.
 * @returns A localized relative time, or the input when unparseable.
 */
export function formatComputedAt(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const diff = at - now;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const { unit, ms } of RELATIVE_UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return rtf.format(0, "minute");
}

/** HTTP status of a rate-limited request. */
const TOO_MANY_REQUESTS = 429;

/**
 * Whether an error is the server's rate-limit answer.
 * @param error Any thrown value.
 */
export function isRateLimited(error: unknown): boolean {
  return error instanceof ApiError && error.status === TOO_MANY_REQUESTS;
}

/**
 * Readable message of a failed request (config errors such as a missing OpenRouter key
 * arrive as an ApiError message).
 * @param error Any thrown value.
 * @returns The ApiError message, or null for other values.
 */
export function errorMessage(error: unknown): string | null {
  return error instanceof ApiError && error.message ? error.message : null;
}
