import type { Clock, Sleep } from '../../src/application/ports.js';

/** Deterministic clock whose `sleep` advances time instantly. */
export interface FakeClock {
  readonly clock: Clock;
  readonly sleep: Sleep;
  /** Moves time forward without sleeping. */
  advance(ms: number): void;
  /** Durations passed to `sleep`, in call order. */
  readonly sleeps: number[];
}

/**
 * Creates a fake clock.
 * @param start Initial time in milliseconds.
 * @returns the fake clock
 */
export function createFakeClock(start = 0): FakeClock {
  let current = start;
  const sleeps: number[] = [];
  return {
    clock: { now: () => current },
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new Error('aborted');
      sleeps.push(ms);
      current += ms;
    },
    advance: (ms) => {
      current += ms;
    },
    sleeps,
  };
}
