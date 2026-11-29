/**
 * Prompt-composition logger. Writes ONE structured info line per LLM call that says how the
 * prompt was assembled: section names, sources, sizes and token estimates, the model and the
 * correlation id. It accepts metadata only: there is no field that carries prompt text, a diff,
 * a document or a secret, so none can be printed. Verbose mode adds per-file and per-reference
 * metadata (paths, URLs cut at `?`, sizes), still never content.
 */

/** Minimal pino-compatible sink: `(fields, message)`. */
export interface PromptLogSink {
  info: (obj: unknown, msg?: string) => void;
}

/** Which LLM call the prompt belongs to. */
export type PromptLogCall = 'intent-classifier' | 'review';

/** One prompt section: a name, where it came from and how big it is. */
export interface PromptLogSection {
  name: string;
  source: string;
  chars: number;
  tokens_est: number;
}

/** One input of the prompt (a link, a file list, the description) and how reading it went. */
export interface PromptLogSource {
  kind: string;
  ref: string;
  status: string;
  chars?: number;
}

/** One changed file as seen by the prompt (verbose only). */
export interface PromptLogFile {
  path: string;
  /** Hunk headers sent for the file. */
  hunks: number;
}

/** Estimated input saving against sending the full diff (all values are estimates). */
export interface PromptLogEstimate {
  fullDiffTokens: number;
  inputTokens: number;
  savedTokens: number;
  savedPct: number;
}

/** Metadata of one prompt. Deliberately has no string field for content. */
export interface PromptLogEntry {
  correlationId: string;
  call: PromptLogCall;
  model: string;
  provider: string;
  sections: readonly PromptLogSection[];
  sources?: readonly PromptLogSource[];
  files?: readonly PromptLogFile[];
  estimate?: PromptLogEstimate;
}

/** The logger the services call. */
export interface PromptLog {
  /**
   * @param entry Prompt metadata.
   * @param via Sink to write to instead of the default one (for example the request logger).
   * @returns Nothing; logging never throws.
   */
  log(entry: PromptLogEntry, via?: PromptLogSink): void;
}

/** Longest text kept for a name, source or reference in the log line. */
const MAX_FIELD_CHARS = 200;

/** Most sections, sources and files written to one line. */
const MAX_ITEMS = 200;

/**
 * Cut a label for the log: query string and fragment dropped, control characters removed,
 * length bounded.
 * @param value Raw label (section source, path or URL).
 * @returns The safe label.
 */
function safeLabel(value: string): string {
  const cut = value.split('?')[0]?.split('#')[0] ?? '';
  const clean = cut.replace(/[\x00-\x1f\x7f]/g, ' ');
  return clean.length > MAX_FIELD_CHARS ? `${clean.slice(0, MAX_FIELD_CHARS)}...` : clean;
}

/**
 * @param n Raw number.
 * @returns A finite non-negative integer.
 */
function safeInt(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/**
 * Build the prompt-composition logger.
 * @param opts.base Default sink (a pino-like logger).
 * @param opts.verbose Add per-file and per-reference metadata. The caller passes the
 *   effective value (off in production); the logger itself reads no environment.
 * @returns The logger.
 */
export function createPromptLog(opts: { base: PromptLogSink; verbose: boolean }): PromptLog {
  return {
    log(entry, via) {
      const sink = via ?? opts.base;
      try {
        const line: Record<string, unknown> = {
          correlationId: safeLabel(entry.correlationId),
          call: entry.call,
          provider: safeLabel(entry.provider),
          model: safeLabel(entry.model),
          sections: entry.sections.slice(0, MAX_ITEMS).map((s) => ({
            name: safeLabel(s.name),
            source: safeLabel(s.source),
            chars: safeInt(s.chars),
            tokens_est: safeInt(s.tokens_est),
          })),
          totalChars: safeInt(entry.sections.reduce((n, s) => n + s.chars, 0)),
          totalTokensEst: safeInt(entry.sections.reduce((n, s) => n + s.tokens_est, 0)),
        };
        if (entry.sources) {
          line.sources = entry.sources.slice(0, MAX_ITEMS).map((s) => ({
            kind: safeLabel(s.kind),
            status: safeLabel(s.status),
            ...(s.chars === undefined ? {} : { chars: safeInt(s.chars) }),
            ...(opts.verbose ? { ref: safeLabel(s.ref) } : {}),
          }));
        }
        if (entry.estimate) {
          line.estimate = {
            fullDiffTokens: safeInt(entry.estimate.fullDiffTokens),
            inputTokens: safeInt(entry.estimate.inputTokens),
            savedTokens: safeInt(entry.estimate.savedTokens),
            savedPct: Number.isFinite(entry.estimate.savedPct) ? entry.estimate.savedPct : 0,
            estimated: true,
          };
        }
        if (opts.verbose && entry.files) {
          line.files = entry.files
            .slice(0, MAX_ITEMS)
            .map((f) => ({ path: safeLabel(f.path), hunks: safeInt(f.hunks) }));
        }
        sink.info(line, 'prompt composition');
      } catch {
        /** Logging must never break the call it describes. */
      }
    },
  };
}
