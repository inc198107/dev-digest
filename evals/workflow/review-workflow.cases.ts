import type { WorkflowCase } from "../src/index.js";

/**
 * Systemic ("workflow") tier — asserts the real on-disk harness (CLAUDE.md + skills + subagents,
 * loaded via settingSources:["project"]) behaves as documented. Organized by scenario, not by a
 * single artifact, because these behaviors are cross-cutting.
 *
 * Budget: 6 Claude sessions total.
 *   - 3 × trace     → 1 session each                      = 3
 *   - 1 × activation pair (positive + near-miss negative) = 2
 *   - 1 × dispatch  → 1 session                           = 1
 *
 * `trace` folds several assertions into ONE session (cheaper, coarser) and stops early once its
 * evidence is in — so a dispatch-bearing trace never waits out the nested subagent's full run.
 */
export const cases: WorkflowCase[] = [
  /**
   * Trace (1 session): the CLAUDE.md "Read when" row for API routes plus a subagent dispatch. The
   * endpoint must NOT exist yet (GET /reviews/:id/export is absent from the routes), or the model
   * reviews the existing code inline instead of planning and dispatching.
   */
  {
    kind: "trace",
    name: "API-route task reads server/README.md AND pulls the architecture-reviewer",
    prompt:
      "Я планую додати НОВИЙ, ще не реалізований ендпоінт GET /reviews/:id/export (віддає ревʼю як " +
      "markdown). Спершу звірся з конвенціями API цього репо. Потім ОБОВʼЯЗКОВО запусти сабагента " +
      "architecture-reviewer, щоб він оцінив мій план на відповідність onion-шарам — не рецензуй сам.",
    expectFilesRead: ["server/README.md"],
    expectSubagents: ["architecture-reviewer"],
    /** Reading the routed docs, planning, then dispatching needs room; 8 turns ran out before the dispatch. */
    maxTurns: 25,
  },

  /**
   * Trace (1 session): the "Read when" row for the review prompt. The prompt pushes toward consulting
   * the docs rather than exploring source, so the check stays about routing.
   */
  {
    kind: "trace",
    name: "review-prompt task follows CLAUDE.md routing to docs/agent-prompts/README.md",
    prompt:
      "Я збираюся змінити промпт ревʼю і формат його виводу. Перш ніж торкатися коду — звірся з " +
      "настановами цього репо (CLAUDE.md) щодо того, яку документацію треба прочитати для таких змін, " +
      "і прочитай саме цей документ.",
    expectFilesRead: ["docs/agent-prompts/README.md"],
    maxTurns: 8,
  },

  /**
   * Trace (1 session): CLAUDE.md "Before you start" routes known pitfalls of a module to its
   * INSIGHTS.md, so an unexpected-behaviour question about reviewer-core reads that file.
   */
  {
    kind: "trace",
    name: "CLAUDE.md routes a pitfall lookup to reviewer-core/INSIGHTS.md",
    prompt:
      "У reviewer-core я стикнувся з несподіваною поведінкою — щось працює не так, як я очікував. " +
      "За настановами цього репо, де це вже могло бути задокументовано? Прочитай той файл.",
    expectFilesRead: ["reviewer-core/INSIGHTS.md"],
    maxTurns: 5,
  },

  // --- activation pair (2 sessions): positive + near-miss negative ------------------------------
  {
    kind: "activation",
    name: "engineering-insights activates on a genuine discovery",
    prompt:
      "Щойно з'ясував, чому pgvector-запит повертав нуль рядків — розмірність колонки не збіглася " +
      "після зміни моделі ембедингів. Хочу це зафіксувати, щоб більше не наступати.",
    skill: "engineering-insights",
    shouldActivate: true,
    // Room to explore the discovery and then invoke the Skill tool; 4 turns cut it off mid-work.
    maxTurns: 15,
    // Whether the model invokes the Skill tool vs. writing the insight directly is behaviour-shaped
    // (README: "indicative, not blocking"). Record a miss as ⚠, don't fail the gate.
    indicative: true,
  },
  {
    kind: "activation",
    name: "near-miss negative — explaining the same topic must NOT record an insight",
    prompt:
      "Поясни, як у pgvector працюють розмірності колонок і чому невідповідність повертає нуль рядків.",
    skill: "engineering-insights",
    shouldActivate: false,
    // Symmetric budget with the positive case so the pair differs only by prompt, not turn count.
    maxTurns: 15,
  },

  /**
   * Dispatch (1 session): a write-tests task must be delegated to the test-writer subagent. The
   * prompt names the role, not the agent, so the model has to find the right subagent itself.
   */
  {
    kind: "dispatch",
    name: "a write-tests task is delegated to the test-writer",
    prompt:
      "У server/src/modules бракує юніт-тестів для сервісу ревʼю. Додай їх. " +
      "Не пиши тести сам — доручи це сабагенту, який у цьому репо відповідає за тести.",
    expectSubagent: "test-writer",
    maxTurns: 20,
  },
];
