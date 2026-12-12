# `eval` — regression cases and scored runs for agents

<!-- generated from: server/src/modules/eval/**, server/src/platform/container.ts, server/src/app.ts, server/src/db/schema/eval.ts, specs/eval-pipeline.md -->

`eval` turns findings a user accepted or dismissed into frozen **eval cases**, replays an agent against
those cases in a **run**, and scores each result against the expectations without calling a model for the
score. A case freezes the PR diff and metadata; a run freezes the agent's configuration (`EvalConfigSnapshot`)
and the cases it includes, so two runs stay comparable after the agent or the case changes. Spec:
`../../../../specs/eval-pipeline.md` (SPEC-05).

## Rings and folders

| Ring | Folder | What lives there |
|------|--------|------------------|
| Domain | `domain/` | Pure rules: `scoring.ts`, `metrics.ts`, `verdict.ts`, `status.ts`, `compare.ts`, `history.ts`, `hashing.ts`, `expectations.ts`, `diff.ts`, `snapshot.ts`, `task.ts`, `types.ts` |
| Application | `application/` | `cases-service.ts`, `runs-service.ts`, `run-executor.ts` and the ports in `ports.ts` |
| Infrastructure | `infrastructure/` | Drizzle `cases-repository.ts`, `runs-repository.ts`, `unit-of-work.ts`, `mappers.ts`, `pg-errors.ts` |
| HTTP | `http/` | `cases-routes.ts` (6 routes), `runs-routes.ts` (7 routes), `schemas.ts`; `routes.ts` registers both |

`constants.ts` holds `EVAL_MAX_CASES_PER_RUN` (50), `EVAL_RUN_START_RATE_LIMIT` (5 per minute) and
`EVAL_RECENT_RUNS` (6). Route list and error codes: `../../../README.md#eval-pipeline-non-obvious`.
Tables: `eval_cases`, `eval_runs`, `eval_run_results` (`src/db/schema/eval.ts`).

## Ports

Declared in `application/ports.ts`; the container (`src/platform/container.ts`) supplies the implementations.

- Storage: `EvalCaseStore`, `EvalRunStore`, `EvalUnitOfWork` (the use case owns the transaction; `EvalRunTx`
  locks the run row and inserts a result only while the run is `running`).
- Read ports into other modules: `EvalFindingSource` (findings with PR context), `EvalAgentDirectory`,
  `EvalSkillSource`.
- Runtime: `EvalLlmFactory`, `EvalDiffParser`, `EvalCancelRegistry` (in-memory cancel flags), `EvalRunExecution`,
  `Clock`, `Background` (`(task) => void`, runs a task detached from the request).

## Run lifecycle

`POST /agents/:id/eval-runs` validates the request, freezes the cases and the agent snapshot, inserts a
`running` row and answers 202. It then hands `EvalRunExecution.execute(runId)` to the injected `Background`.
The executor runs the cases one at a time in creation order, calls `reviewPullRequest` from `reviewer-core`
with the frozen diff only (no repo-intel, PR intent or project context), applies the grounding gate, scores the
case and writes the result and the run aggregates in one transaction.

```mermaid
stateDiagram-v2
  [*] --> running : POST /agents/:id/eval-runs (202)
  running --> done : last case finished, at least one case scored
  running --> failed : last case finished, every case ended as error
  running --> cancelled : POST /eval-runs/:id/cancel
  running --> interrupted : boot reaper
  done --> [*]
  failed --> [*]
  cancelled --> [*]
  interrupted --> [*]
```

The diagram shows the five values of `EvalRunStatus`. `running` is the only non-terminal one
(`isTerminalRunStatus`). `finalStatus` picks `done` or `failed` once the last case finishes. `cancelIfRunning`
and `finalizeIfRunning` only change a run that is still `running`, so a late result of a cancelled run is
dropped. `markRunningInterrupted` is the boot reaper: `app.ts` calls `evalRunsService.reapInterrupted()` on boot
and logs the count.

Eval runs do not write `agent_runs`, `reviews`, `findings` or `pr_files`, and use neither `JobRunner` nor
`RunBus`. State lives only in Postgres, so a restart orphans nothing except the in-memory cancel flags; one API
instance per DB, as for reviews.

## Scoring rule

`domain/scoring.ts`, pure and deterministic. A finding (after the grounding gate) matches an expectation when:

1. the file is exactly equal;
2. the inclusive line ranges overlap;
3. the category is equal;
4. when `must_mention` is non-empty, at least one term is a case-insensitive literal substring of the finding's
   title, rationale or suggestion.

Severity and title are not compared. Expectations are taken in stored order; each pairs with the first unpaired
matching finding in output order (greedy, one to one). An unmatched expectation then takes the first unpaired
finding that overlaps its location but fails category or `must_mention`: a **near-miss**, counted separately.
For a `must_find` case the pair kind is `match` and the case passes when every expectation matched; for a
`must_not_flag` case it is `violation` and the case passes when none matched. Findings left without a pair are
`unlabelled`.

Aggregates (`domain/metrics.ts`): `recall`, `precision`, `citation_accuracy` (kept over returned findings),
`cases_passed/failed/error`, `invalid_citations`, `near_misses`, `unlabelled`, duration and cost. A ratio with a
zero denominator is `null`. Error cases are excluded from every ratio. Manual verdicts (`PUT
/eval-runs/:id/verdicts`: `wrong_issue` on a match or violation, `actually_correct` on a near-miss) never change
the mechanical fields; they feed separate `reviewed_recall` and `reviewed_precision` (and `pairs_reviewed` of
`pairs_total`), and case pass or fail stays mechanical.

## Known limitations

From the spec ("Known limitations of the match rule"):

- Renamed files never match: the path must be equal.
- Wide line ranges overlap almost any expectation in the file.
- With `must_mention`, a correct finding in other words is a false miss (shown as a near-miss, correctable by a verdict).
- Five coarse categories: two issues of one category at the same lines match when no term is set.
- Expectations are anchored to new-side lines; an issue only on deleted lines cannot be anchored.
- Full-file finding kinds (`secret_leak`, `lethal_trifecta`, `phantom`, `hook`) pass the grounding gate anywhere in the
  file but are matched by lines; a case whose source finding lies outside every hunk is refused at creation.
- Eval context differs from production: no repo-intel, PR intent or project context, so an agent relying on them
  scores lower than it reviews.
- LLM non-determinism: one run is a noisy measurement; small deltas in Compare can be noise.
- The pairing is greedy, deterministic and not globally optimal.
