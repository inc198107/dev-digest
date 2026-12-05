/**
 * Route-only schemas of the project-context module. The request and response contracts
 * (`ContextDocumentList`, `ContextAttachmentsBody`, `AgentContext`, ...) live in `@devdigest/shared`;
 * the `:id` path param is the shared uuid `IdParams` from `modules/_shared/schemas.ts`.
 */
export { IdParams } from '../_shared/schemas.js';

/** Per-route rate limit of the two `GET /repos/:id/context*` routes (disk reads). */
export const CONTEXT_RATE_LIMIT = { max: 30, timeWindow: '1 minute' } as const;

/**
 * Per-route rate limit of the two `PUT /(agents|skills)/:id/context` routes: a save reads and counts
 * the tokens of every newly added document. Higher than {@link CONTEXT_RATE_LIMIT} because the UI
 * sends one save per checkbox toggle.
 */
export const CONTEXT_SAVE_RATE_LIMIT = { max: 60, timeWindow: '1 minute' } as const;
