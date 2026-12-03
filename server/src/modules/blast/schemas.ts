import { IdParams } from '../_shared/schemas.js';

/** Route-only Zod schemas of the blast module (http ring). The response is the shared `BlastRadius`. */
export const BlastParams = IdParams;
export type BlastParams = IdParams;
