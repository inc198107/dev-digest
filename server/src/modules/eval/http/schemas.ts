import { z } from 'zod';
import { EvalCase, EvalCaseSummary } from '@devdigest/shared';

/** Response of `GET /agents/:id/eval-cases`. */
export const EvalCaseSummaryList = z.array(EvalCaseSummary);

/** Response of the single-case routes. */
export const EvalCaseResponse = EvalCase;

/** Empty body of a 204 response. */
export const NoContent = z.null();
