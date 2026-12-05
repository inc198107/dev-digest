/**
 * Route-only schemas of the project-context module. The request and response contracts
 * (`ContextDocumentList`, `ContextAttachmentsBody`, `AgentContext`, ...) live in `@devdigest/shared`;
 * the `:id` path param is the shared uuid `IdParams` from `modules/_shared/schemas.ts`.
 */
export { IdParams } from '../_shared/schemas.js';

/** Per-route rate limit of the two `GET /repos/:id/context*` routes (disk reads). */
export const CONTEXT_RATE_LIMIT = { max: 30, timeWindow: '1 minute' } as const;
