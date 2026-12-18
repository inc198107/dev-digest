import { z } from 'zod';
import {
  EvalCase,
  EvalCaseSummary,
  EvalCompare,
  EvalDashboard,
  EvalRunDetail,
  EvalRunHistory,
  EvalRunRecord,
} from '@devdigest/shared';

/** Response of `GET /agents/:id/eval-cases`. */
export const EvalCaseSummaryList = z.array(EvalCaseSummary);

/** Response of the single-case routes. */
export const EvalCaseResponse = EvalCase;

/** Empty body of a 204 response. */
export const NoContent = z.null();

/** Response of `POST /agents/:id/eval-runs` and `POST /eval-runs/:id/cancel`. */
export const EvalRunRecordResponse = EvalRunRecord;

/** Response of `GET /agents/:id/eval-runs`. */
export const EvalRunHistoryResponse = EvalRunHistory;

/** Response of `GET /eval-runs/:id` and `PUT /eval-runs/:id/verdicts`. */
export const EvalRunDetailResponse = EvalRunDetail;

/** Response of `GET /eval-runs/compare`. */
export const EvalCompareResponse = EvalCompare;

/** Response of `GET /evals/dashboard`. */
export const EvalDashboardResponse = EvalDashboard;
