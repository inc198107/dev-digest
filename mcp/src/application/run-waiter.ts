import { ApiFailure } from './ports.js';
import type { Clock, DevDigestApi, ProgressSink, RunView, Sleep } from './ports.js';

/** First polling interval (A3). */
export const POLL_INITIAL_MS = 2000;
/** Polling interval ceiling (A3). */
export const POLL_MAX_MS = 5000;
/** Growth factor of the polling interval (A3). */
export const POLL_BACKOFF = 1.5;
/** Transient poll failures in a row tolerated before giving up. */
export const MAX_CONSECUTIVE_TRANSIENT = 3;

/** Inputs of {@link waitForRun}. */
export interface WaitForRunOptions {
  /** Longest total wait in milliseconds. */
  readonly budgetMs: number;
  readonly clock: Clock;
  readonly sleep: Sleep;
  /** Receives one report per poll; omitted means no progress. */
  readonly progress?: ProgressSink;
  /** Aborts the wait only; the run itself is never cancelled (A7). */
  readonly signal?: AbortSignal;
}

/** How a wait ended. */
export type WaitResult =
  /** The run reached `done`, `failed` or `cancelled`. */
  | { readonly state: 'terminal'; readonly run: RunView }
  /** The budget ran out while the run was still going. */
  | { readonly state: 'budget' }
  /** The caller aborted the wait. */
  | { readonly state: 'aborted' }
  /** Too many transient failures in a row; `failure` is the last one. */
  | { readonly state: 'unavailable'; readonly failure: ApiFailure }
  /** A non-transient failure (for example the run vanished). */
  | { readonly state: 'failed_call'; readonly failure: ApiFailure };

/**
 * Whether a poll failure is worth retrying on the next tick.
 * @param failure The failure.
 * @returns true for 429, unreachable and timeout
 */
function isTransient(failure: ApiFailure): boolean {
  return failure.kind === 'rate_limited' || failure.kind === 'unreachable' || failure.kind === 'timeout';
}

/**
 * Polls `GET /runs/:id` until the run is terminal, the budget is spent or the wait is aborted.
 * The interval starts at 2 s and grows by 1.5x up to 5 s. Time and sleeping go only through the
 * injected `clock` and `sleep`. Progress is reported after every poll when a sink is given.
 * @param api The API.
 * @param runId Run to wait for.
 * @param options Budget, time sources, progress and abort signal.
 * @returns how the wait ended
 */
export async function waitForRun(api: DevDigestApi, runId: string, options: WaitForRunOptions): Promise<WaitResult> {
  const { budgetMs, clock, sleep, progress, signal } = options;
  const callOptions = signal ? { signal } : {};
  const started = clock.now();
  let interval = POLL_INITIAL_MS;
  let transientInRow = 0;

  for (;;) {
    if (signal?.aborted) return { state: 'aborted' };

    let note = 'review is running';
    try {
      const run = await api.getRun(runId, callOptions);
      transientInRow = 0;
      if (run.status !== 'running') return { state: 'terminal', run };
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      if (error.kind === 'aborted' || signal?.aborted) return { state: 'aborted' };
      if (!isTransient(error)) return { state: 'failed_call', failure: error };
      transientInRow += 1;
      if (transientInRow >= MAX_CONSECUTIVE_TRANSIENT) return { state: 'unavailable', failure: error };
      note = 'retrying after a temporary API error';
    }

    const elapsed = clock.now() - started;
    if (elapsed >= budgetMs) return { state: 'budget' };
    await report(progress, elapsed, budgetMs, note);

    try {
      await sleep(Math.min(interval, budgetMs - elapsed), signal);
    } catch {
      return { state: 'aborted' };
    }
    interval = Math.min(POLL_MAX_MS, Math.round(interval * POLL_BACKOFF));
  }
}

/**
 * Sends one progress update; a failing sink never breaks the wait.
 * @param progress The sink, if any.
 * @param elapsedMs Time waited so far.
 * @param budgetMs Total wait budget.
 * @param message Short status text (no repo content).
 * @returns a promise resolved once reported
 */
async function report(
  progress: ProgressSink | undefined,
  elapsedMs: number,
  budgetMs: number,
  message: string,
): Promise<void> {
  if (!progress) return;
  try {
    await progress.report({ progress: elapsedMs / 1000, total: budgetMs / 1000, message });
  } catch {
    return;
  }
}
