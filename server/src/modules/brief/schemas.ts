import { IdParams } from '../_shared/schemas.js';

/** Route-only Zod schemas of the brief module (http ring). Responses are the shared `PrBriefState` and `PrBriefRecord`. */
export const BriefParams = IdParams;
export type BriefParams = IdParams;
