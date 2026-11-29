import type { PrIntentRecord } from '@devdigest/shared';

/**
 * Intent domain (domain ring): pure rules, no I/O, no clock.
 * Placeholder: T4 adds the reference parser, budgets and classifier message builder.
 */

/** Intent as persisted: the contract record without `stale`, which the service computes. */
export type StoredIntent = Omit<PrIntentRecord, 'stale'>;
