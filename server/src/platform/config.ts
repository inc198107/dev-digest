import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:5432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  /** Intent layer: external https links of a PR description are fetched. Default ON; set INTENT_EXTERNAL_FETCH=false to block them. */
  INTENT_EXTERNAL_FETCH: z.string().optional(),
  /** Prompt-composition log. 'verbose' adds per-file/per-reference metadata (never content); ignored in production. */
  DEVDIGEST_PROMPT_LOG: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['off', 'verbose']).optional()),
  /** Comma-separated top-level folders listed as project context. Unset → DEFAULT_CONTEXT_FOLDERS. */
  PROJECT_CONTEXT_FOLDERS: z.string().optional(),
  API_PORT: z.coerce.number().int().default(3001),
  WEB_PORT: z.coerce.number().int().default(3000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  /** CI runner build directory whose files are exported (SPEC-07). Not a secret. Default ../agent-runner/dist. */
  DEVDIGEST_RUNNER_DIST_DIR: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  webPort: number;
  /** Absolute path where repos are cloned (~/.devdigest/workspace by default). */
  cloneDir: string;
  /** Absolute path to the agent-runner build directory exported to CI (DEVDIGEST_RUNNER_DIST_DIR; default ../agent-runner/dist). */
  ciRunnerDistDir: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Allowed CORS origin for the Next.js dev server. */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /** Whether external https links in a PR description are fetched for the intent. Default true. */
  intentExternalFetch: boolean;
  /** Verbose prompt-composition log: DEVDIGEST_PROMPT_LOG=verbose and NODE_ENV is not production. */
  promptLogVerbose: boolean;
  /** Top-level repo folders scanned for project-context markdown documents. */
  contextFolders: string[];
  /** Human-readable warning when PROJECT_CONTEXT_FOLDERS was invalid and the default is used; else null. */
  contextFoldersWarning: string | null;
};

/** Folders listed as project context when PROJECT_CONTEXT_FOLDERS is unset or invalid. */
export const DEFAULT_CONTEXT_FOLDERS: readonly string[] = ['specs', 'docs', 'insights'];

/**
 * Parses the PROJECT_CONTEXT_FOLDERS value into a folder list.
 * Unset → default without a warning. Empty/separator-only value, or any name containing
 * `/`, `\` or `..` → default plus a warning. Otherwise names are trimmed and deduplicated
 * case-insensitively (first spelling wins).
 * @param raw - the raw env value, or undefined when unset.
 * @returns the folders to scan and an optional warning for the startup log.
 */
export function parseContextFolders(raw: string | undefined): {
  folders: string[];
  warning: string | null;
} {
  const fallback = [...DEFAULT_CONTEXT_FOLDERS];
  if (raw === undefined) return { folders: fallback, warning: null };
  const names = raw
    .split(',')
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
  if (names.length === 0) {
    return {
      folders: fallback,
      warning: `PROJECT_CONTEXT_FOLDERS is empty; using the default (${fallback.join(', ')})`,
    };
  }
  const bad = names.find((n) => n.includes('/') || n.includes('\\') || n.includes('..'));
  if (bad !== undefined) {
    return {
      folders: fallback,
      warning: `PROJECT_CONTEXT_FOLDERS entry "${bad}" must be a plain folder name (no "/", "\\" or ".."); using the default (${fallback.join(', ')})`,
    };
  }
  const seen = new Set<string>();
  const folders: string[] = [];
  for (const n of names) {
    const key = n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    folders.push(n);
  }
  return { folders, warning: null };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const cloneDirRaw =
    parsed.DEVDIGEST_CLONE_DIR ?? join(homedir(), '.devdigest', 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  const runnerDistRaw = parsed.DEVDIGEST_RUNNER_DIST_DIR ?? '../agent-runner/dist';
  const ciRunnerDistDir = isAbsolute(runnerDistRaw) ? runnerDistRaw : resolve(process.cwd(), runnerDistRaw);
  const contextFolders = parseContextFolders(parsed.PROJECT_CONTEXT_FOLDERS);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    webPort: parsed.WEB_PORT,
    cloneDir,
    ciRunnerDistDir,
    secretsPath: join(homedir(), '.devdigest', 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    webOrigin: `http://localhost:${parsed.WEB_PORT}`,
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
    intentExternalFetch: parsed.INTENT_EXTERNAL_FETCH !== 'false',
    promptLogVerbose: parsed.DEVDIGEST_PROMPT_LOG === 'verbose' && parsed.NODE_ENV !== 'production',
    contextFolders: contextFolders.folders,
    contextFoldersWarning: contextFolders.warning,
  };
}
