import { IdParams } from '../_shared/schemas.js';

/** Route-only Zod schemas of the intent module (http ring). The response is the shared `PrIntentRecord`. */
export const IntentParams = IdParams;
export type IntentParams = IdParams;
