import * as t from '../../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { PgFixture } from './pg.js';

/**
 * `runReview` is fire-and-forget: the POST returns runIds immediately and each
 * agent's review is persisted in the background (the client subscribes to SSE).
 * Tests that assert on persisted reviews/findings/traces must first wait for the
 * background runs to finish. This polls `agent_runs` until every row for the PR
 * reaches a terminal status (done / failed / cancelled).
 */
const TERMINAL = new Set(['done', 'failed', 'cancelled']);

/**
 * Wait until the PR's review runs reach a terminal status.
 * @param db The test database.
 * @param prId The pull request whose runs to wait for.
 * @param opts `expected` = how many terminal runs to wait for (default: every row);
 *   `timeoutMs` = how long to wait before failing (default 30 s, well under the 120 s test timeout).
 * @returns The PR's `agent_runs` rows once the condition holds.
 * @throws Error when the runs are still not terminal after `timeoutMs`, with their statuses, so a
 *   slow run fails here with a clear message instead of a later empty-list assertion.
 */
export async function waitForPrRuns(
  db: PgFixture['handle']['db'],
  prId: string,
  opts: { expected?: number; timeoutMs?: number } = {},
): Promise<Array<typeof t.agentRuns.$inferSelect>> {
  const { expected, timeoutMs = 30_000 } = opts;
  const start = Date.now();
  for (;;) {
    const runs = await db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, prId));
    const terminal = runs.filter((r) => TERMINAL.has(r.status ?? ''));
    // With an explicit `expected`, wait until that many runs finish (ignores any
    // extra rows, e.g. a trifecta scan). Otherwise wait for all rows to settle.
    const done =
      expected != null
        ? terminal.length >= expected
        : runs.length > 0 && terminal.length === runs.length;
    if (done) return runs;
    if (Date.now() - start > timeoutMs) {
      const statuses = runs.map((r) => r.status ?? 'null').join(', ') || 'no runs';
      throw new Error(
        `waitForPrRuns: runs of PR ${prId} not terminal after ${timeoutMs} ms ` +
          `(expected ${expected ?? 'all'} terminal; statuses: ${statuses})`,
      );
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}
