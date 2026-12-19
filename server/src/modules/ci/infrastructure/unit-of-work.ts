import type { Db } from '../../../db/client.js';
import type { CiStore, CiUnitOfWork } from '../application/ports.js';
import { DrizzleCiStore } from './repository.js';

/** Unit of work over Drizzle: one transaction, a store bound to it (AC-90, AC-93). */
export class DrizzleCiUnitOfWork implements CiUnitOfWork {
  /**
   * @param db The shared client that opens transactions.
   */
  constructor(private readonly db: Db) {}

  /**
   * @param work Operations to run against a transaction-bound store.
   * @returns What `work` returns, after the transaction commits; a throw rolls everything back.
   */
  run<T>(work: (store: CiStore) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleCiStore(tx)));
  }
}
