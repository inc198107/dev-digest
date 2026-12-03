import { existsSync } from "node:fs";
import { join } from "node:path";

/** Environment and platform inputs for {@link resolveBin}; injectable for checks. */
export interface ResolveBinInput {
  env: Record<string, string | undefined>;
  platform: string;
  arch: string;
  exists?: (path: string) => boolean;
}

/**
 * Resolve the agent-browser executable. `AGENT_BROWSER_BIN` always wins. On
 * Windows the global npm install exposes only a `.cmd` shim that `execFile`
 * cannot spawn, so fall back to the native exe under `%APPDATA%/npm` when it
 * exists; otherwise return the bare name and let PATH lookup decide.
 *
 * @param input - env, platform, arch and an optional existence probe.
 * @returns the binary name or absolute path to pass to `execFile`.
 */
export function resolveBin(input: ResolveBinInput): string {
  const { env, platform, arch, exists = existsSync } = input;
  if (env.AGENT_BROWSER_BIN) return env.AGENT_BROWSER_BIN;
  if (platform === "win32" && env.APPDATA) {
    const exe = join(
      env.APPDATA,
      "npm",
      "node_modules",
      "agent-browser",
      "bin",
      `agent-browser-win32-${arch}.exe`,
    );
    if (exists(exe)) return exe;
  }
  return "agent-browser";
}
