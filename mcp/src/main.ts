import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from './config.js';
import { createHttpApi } from './infrastructure/http-api.js';
import { createStderrLogger } from './logger.js';
import { createDevDigestServer } from './presentation/server.js';

/**
 * Sleeps for `ms`, rejecting early when the signal aborts.
 * @param ms Duration in milliseconds.
 * @param signal Optional abort signal.
 * @returns a promise resolved after the wait
 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Writes a fatal error line to stderr (name only, never message text) and exits with code 1.
 * @param event Event name.
 * @param error The thrown value.
 */
function die(event: string, error: unknown): never {
  const name = error instanceof Error ? error.name : 'unknown';
  process.stderr.write(`${JSON.stringify({ level: 'error', event, name })}\n`);
  process.exit(1);
}

/**
 * Composition root: reads the environment once, builds the HTTP adapter and serves MCP over
 * stdio. stdout carries only JSON-RPC; everything else goes to stderr. The process ends when
 * stdin closes.
 */
function main(): void {
  const logger = createStderrLogger();
  const { config, warnings } = loadConfig(process.env);
  for (const warning of warnings) logger.warn('config_warning', { message: warning });

  const api = createHttpApi({ baseUrl: config.apiUrl, fetch: globalThis.fetch, logger });
  const deps = { api, config, clock: { now: () => Date.now() }, sleep, logger };

  logger.info('starting', { transport: 'stdio', api_url: config.apiUrl });
  serveStdio(() => createDevDigestServer(deps), {
    onerror: (error) => logger.error('transport_error', { name: error.name }),
  });
}

process.on('unhandledRejection', (reason) => die('unhandled_rejection', reason));
try {
  main();
} catch (error) {
  die('fatal', error);
}
