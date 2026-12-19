import { describe, expect, it } from 'vitest';
import {
  decodeCursor,
  displayStatusOf,
  encodeCursor,
  rangeStart,
} from '../src/modules/ci/domain/runs-query.js';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('rangeStart', () => {
  /** AC-160: 24h, 7d and 30d reach exactly that far back from the request time. */
  it('AC-160 returns the exact boundary of each preset', () => {
    /** The 24h preset reaches back exactly one day. */
    expect(rangeStart(NOW, '24h')).toBe('2026-12-17T12:00:00.000Z');
    /** The 7d preset reaches back exactly seven days. */
    expect(rangeStart(NOW, '7d')).toBe('2026-12-11T12:00:00.000Z');
    /** The 30d preset reaches back exactly thirty days. */
    expect(rangeStart(NOW, '30d')).toBe('2026-11-18T12:00:00.000Z');
  });

  /** AC-160: `all` applies no time limit. */
  it('AC-160 returns null for all', () => {
    /** The all preset applies no time limit. */
    expect(rangeStart(NOW, 'all')).toBeNull();
  });
});

describe('cursor', () => {
  /** AC-104: a cursor survives encode and decode, including a null start time. */
  it('AC-104 round-trips', () => {
    const a = { ranAt: '2026-12-18T10:00:00.000Z', githubRunId: 42 };
    const b = { ranAt: null, githubRunId: 7 };
    /** A cursor round-trips through encode and decode. */
    expect(decodeCursor(encodeCursor(a))).toEqual({ cursor: a, invalid: false });
    /** A cursor with a null start time round-trips. */
    expect(decodeCursor(encodeCursor(b))).toEqual({ cursor: b, invalid: false });
  });

  /** AC-104: no cursor is the first page, not an error. */
  it('AC-104 treats a missing cursor as the first page', () => {
    /** A missing cursor is the first page. */
    expect(decodeCursor(undefined)).toEqual({ cursor: null, invalid: false });
  });

  /** AC-104: malformed cursors are flagged instead of throwing. */
  it('AC-104 flags malformed cursors', () => {
    const wrong = Buffer.from(JSON.stringify({ r: 5, i: 'x' })).toString('base64url');
    for (const raw of ['%%%', 'bm90IGpzb24', wrong]) {
      /** Each malformed cursor is flagged invalid instead of throwing. */
      expect(decodeCursor(raw)).toEqual({ cursor: null, invalid: true });
    }
  });
});

describe('displayStatusOf', () => {
  /** AC-114: unverified wins over the stored status. */
  it('AC-114 shows unverified for an unverified run whatever its status', () => {
    /** An unverified failed run shows as unverified. */
    expect(displayStatusOf({ verification: 'unverified', status: 'failed' })).toBe('unverified');
    /** An unverified succeeded run shows as unverified. */
    expect(displayStatusOf({ verification: 'unverified', status: 'succeeded' })).toBe('unverified');
  });

  /** AC-114: running, failed and completed follow the status of a non-unverified run. */
  it('AC-114 maps the other statuses', () => {
    /** A running run shows as running. */
    expect(displayStatusOf({ verification: null, status: 'running' })).toBe('running');
    /** A failed run shows as failed. */
    expect(displayStatusOf({ verification: null, status: 'failed' })).toBe('failed');
    /** A verified succeeded run shows as completed. */
    expect(displayStatusOf({ verification: 'verified', status: 'succeeded' })).toBe('completed');
    /** A verified no_findings run shows as completed. */
    expect(displayStatusOf({ verification: 'verified', status: 'no_findings' })).toBe('completed');
  });
});
