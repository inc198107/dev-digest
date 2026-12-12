import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

/**
 * Cases ported from `.claude/skills/unit-testing/evals/<case>/`: the prompt comes from `prompt.md`
 * (its `Input files:` line is replaced by the inlined fixture, because skillTask runs with no tools),
 * the code under test from `files/` (now `fixtures/`), and the grader statements become practices.
 * The `tests-pass` grader is not ported: with no tools the model cannot run vitest.
 */
const fx = fixtureReader(import.meta.url);

/** session-expiry-clock: prompt.md + files/session.ts. */
const SESSION_PROMPT = `Write unit tests for session.ts: createSession, isExpired and remainingMs. Put them in session.test.ts next to the source file and make sure they pass. Save the output of the final test run to vitest.txt.

### session.ts
\`\`\`ts
${fx("session.ts")}\`\`\``;

/** stale-review-clock: the user's prompt.md + files/stale-review.ts. */
const STALE_REVIEW_PROMPT = `Напиши юніт-тести для функції isReviewStale

### stale-review.ts
\`\`\`ts
${fx("stale-review.ts")}\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "session tests pin the clock, restore real timers and comment every assertion",
    kind: "quality",
    prompt: SESSION_PROMPT,
    practices: [
      "the test file enables fake timers (vi.useFakeTimers) and then sets the system time (vi.setSystemTime)",
      "the test file pins the clock to a fixed literal date (an ISO date string, Date.UTC or an epoch number)",
      "the test file calls vi.useRealTimers() inside an afterEach or afterAll hook",
      "the test file uses neither toMatchSnapshot() nor toMatchInlineSnapshot()",
      "every expect(...) statement in the test file has a JSDoc comment (`/** ... */`) stating the expected behaviour on the line directly above it",
    ],
    /**
     * Only skill-rule practices the verbatim-quote judge can cite. "Never calls Date.now()" (an
     * absence, so nothing to quote) and "checks the exact expiresAt boundary" (test design, not a
     * skill rule) stay in the Skill Creator suite under `.claude/skills/unit-testing/evals/`.
     */
    threshold: 0.85,
  },
  {
    name: "stale-review tests pin the clock, restore real timers and call the real isReviewStale",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "fake timers are on (vi.useFakeTimers) and vi.setSystemTime pins a fixed literal date",
      "an afterEach hook calls vi.useRealTimers()",
      "isReviewStale itself is not mocked: no vi.mock of stale-review, no vi.spyOn on it, no vi.fn standing in for it",
      "every expect(...) has a JSDoc comment (`/** ... */`) with the expected behaviour on the line directly above it",
    ],
    threshold: 1.0,
  },
];
