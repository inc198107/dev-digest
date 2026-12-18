import type { Db } from '../../../db/client.js';
import type { ReviewStartStore, ReviewStartUnitOfWork } from '../ports.js';
import { ReviewStartRepository } from './start.repo.js';

/** Unit of work over Drizzle: one transaction around starting a review request (SPEC-06 AC-6). */
export class DrizzleReviewStartUnitOfWork implements ReviewStartUnitOfWork {
  /**
   * @param db - the shared client that opens transactions
   */
  constructor(private readonly db: Db) {}

  /**
   * @param work - writes to run against a transaction-bound store
   * @returns what `work` returns, after the transaction commits; a throw rolls everything back
   */
  run<T>(work: (store: ReviewStartStore) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new ReviewStartRepository(tx)));
  }
}
