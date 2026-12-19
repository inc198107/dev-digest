/**
 * Left-pads a number to two digits.
 * @param n The number.
 * @returns The two-digit string.
 */
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats an ISO timestamp as `YYYY-MM-DD HH:mm` in the local time zone.
 * @param iso ISO timestamp, or null.
 * @returns The formatted time, or null when missing or unparseable.
 */
export function formatRunTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * Formats a duration in seconds with one decimal (`12.3`).
 * @param seconds Duration in seconds.
 * @returns The number as text, or null when missing.
 */
export function formatDurationSeconds(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  return seconds.toFixed(1);
}

/**
 * Shortens a commit sha to 7 characters.
 * @param sha Full sha, or null.
 * @returns The first 7 characters, or null when missing.
 */
export function shortSha(sha: string | null | undefined): string | null {
  return sha ? sha.slice(0, 7) : null;
}
