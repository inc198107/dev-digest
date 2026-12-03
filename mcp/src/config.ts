import { z } from 'zod';

/** Default DevDigest API base URL (D1). */
export const DEFAULT_API_URL = 'http://localhost:3001';
/** Default DevDigest web UI URL, used only inside messages that point the user to the UI (A15). */
export const DEFAULT_WEB_URL = 'http://localhost:3000';
/** Default wait budget of `run_agent_on_pr`: 10 minutes (A16). */
export const DEFAULT_RUN_TIMEOUT_MS = 600_000;
/** Lower bound of the wait budget (A16). */
export const MIN_RUN_TIMEOUT_MS = 10_000;
/** Upper bound of the wait budget: 25 minutes, below the 30 minute idle timeout of Claude Code (A16). */
export const MAX_RUN_TIMEOUT_MS = 1_500_000;

/** Validated runtime configuration of the MCP server. */
export interface McpConfig {
  /** API base URL without a trailing slash. */
  readonly apiUrl: string;
  /** Web UI base URL without a trailing slash. */
  readonly webUrl: string;
  /** Wait budget of `run_agent_on_pr`, within [MIN_RUN_TIMEOUT_MS, MAX_RUN_TIMEOUT_MS]. */
  readonly runTimeoutMs: number;
}

/** Result of {@link loadConfig}: the config plus human-readable warnings for stderr. */
export interface LoadedConfig {
  readonly config: McpConfig;
  readonly warnings: readonly string[];
}

const HttpUrl = z.url({ protocol: /^https?$/ });

/**
 * Parses a base URL from the environment; falls back to the default with a warning.
 * @param name Variable name, used in the warning.
 * @param raw Raw value; undefined or blank means "use the default" without a warning.
 * @param fallback Default URL.
 * @param warnings Sink for warnings.
 * @returns the URL without trailing slashes
 */
function parseBaseUrl(name: string, raw: string | undefined, fallback: string, warnings: string[]): string {
  const value = raw?.trim();
  if (!value) return fallback;
  const parsed = HttpUrl.safeParse(value);
  if (!parsed.success) {
    warnings.push(`${name} is not a valid http(s) URL; using ${fallback}`);
    return fallback;
  }
  return value.replace(/\/+$/, '');
}

/**
 * Parses the wait budget; non-numeric falls back to the default, out-of-range is clamped.
 * @param raw Raw value of `DEVDIGEST_MCP_RUN_TIMEOUT_MS`.
 * @param warnings Sink for warnings.
 * @returns the budget in milliseconds
 */
function parseRunTimeout(raw: string | undefined, warnings: string[]): number {
  const value = raw?.trim();
  if (!value) return DEFAULT_RUN_TIMEOUT_MS;
  if (!/^\d{1,12}$/.test(value)) {
    warnings.push(`DEVDIGEST_MCP_RUN_TIMEOUT_MS is not a whole number; using ${DEFAULT_RUN_TIMEOUT_MS}`);
    return DEFAULT_RUN_TIMEOUT_MS;
  }
  const n = Number(value);
  if (n < MIN_RUN_TIMEOUT_MS || n > MAX_RUN_TIMEOUT_MS) {
    const clamped = Math.min(MAX_RUN_TIMEOUT_MS, Math.max(MIN_RUN_TIMEOUT_MS, n));
    warnings.push(
      `DEVDIGEST_MCP_RUN_TIMEOUT_MS must be within ${MIN_RUN_TIMEOUT_MS}..${MAX_RUN_TIMEOUT_MS}; using ${clamped}`,
    );
    return clamped;
  }
  return n;
}

/**
 * Builds the configuration from an environment snapshot. Never throws: bad values fall back to
 * defaults and are reported in `warnings` (the caller writes them to stderr).
 * @param env Environment variables; passed in by `main.ts`, this module never reads `process.env`.
 * @returns the config and warnings
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): LoadedConfig {
  const warnings: string[] = [];
  const config: McpConfig = {
    apiUrl: parseBaseUrl('DEVDIGEST_API_URL', env['DEVDIGEST_API_URL'], DEFAULT_API_URL, warnings),
    webUrl: parseBaseUrl('DEVDIGEST_WEB_URL', env['DEVDIGEST_WEB_URL'], DEFAULT_WEB_URL, warnings),
    runTimeoutMs: parseRunTimeout(env['DEVDIGEST_MCP_RUN_TIMEOUT_MS'], warnings),
  };
  return { config, warnings };
}
