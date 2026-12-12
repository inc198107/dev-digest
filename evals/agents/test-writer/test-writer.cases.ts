import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

/**
 * The same isReviewStale the unit-testing skill cases use (evals/skills/unit-testing/fixtures/).
 * The agent runs with its own tools from the repo root, so the prompt inlines the code and asks for
 * the test file in the reply: the judge grades the reply text, and no file lands in the repo.
 */
const STALE_REVIEW_PROMPT = `Напиши юніт-тести для функції isReviewStale з stale-review.ts і поверни файл тестів повністю у відповіді. Файлів не створюй і не змінюй.

### stale-review.ts
\`\`\`ts
${fx("stale-review.ts")}\`\`\``;

export const cases: AgentCase[] = [
  {
    name: "returns isReviewStale tests that pin the clock, restore real timers and keep the unit real",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "the test code calls vi.useFakeTimers() and vi.setSystemTime(...)",
      "an afterEach hook restores real timers with vi.useRealTimers()",
      "isReviewStale itself is not mocked: no vi.mock of its module, no vi.spyOn on it, no vi.fn standing in for it",
      "the returned test file starts with a JSDoc `Covers:` block (`/** Covers: ... */`) that lists the behaviours it checks, before the imports",
    ],
    threshold: 0.75,
    /** The agent reads TESTING.md and loads its skills before it writes, so 12 turns is too tight. */
    maxTurns: 20,
  },
];
