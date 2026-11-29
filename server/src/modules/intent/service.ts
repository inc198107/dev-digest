import type { IntentStore } from './ports.js';

/** What the intent use cases need, injected by the routes plugin. */
export interface IntentServiceDeps {
  store: IntentStore;
}

/** Intent use cases (application ring). Placeholder: T4 adds get, recompute and intentForReview. */
export class IntentService {
  /**
   * @param deps Ports this service depends on.
   */
  constructor(protected readonly deps: IntentServiceDeps) {}
}
