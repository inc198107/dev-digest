/** Scalar values allowed in a log line; free text from repos must never be passed here (A28). */
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

/** Structured logger writing JSON lines to stderr only. */
export interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

/**
 * Creates a logger that writes one JSON line per event through `write`.
 * @param write Line sink; must target stderr (stdout is reserved for MCP JSON-RPC).
 * @returns the logger
 */
export function createLogger(write: (line: string) => void): Logger {
  const emit = (level: 'info' | 'warn' | 'error', event: string, fields?: LogFields): void => {
    write(`${JSON.stringify({ level, event, ...fields })}\n`);
  };
  return {
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
  };
}

/**
 * Creates the production logger bound to `process.stderr`.
 * @returns the logger
 */
export function createStderrLogger(): Logger {
  return createLogger((line) => {
    process.stderr.write(line);
  });
}

/** Logger that drops everything; the default in tests. */
export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
