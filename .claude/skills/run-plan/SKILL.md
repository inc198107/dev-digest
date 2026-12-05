---
name: run-plan
description: Runs an approved DevDigest implementation plan (docs/plans/<feature>.md written by implementation-planner) end to end in the main session - dispatches implementer agents per the plan's parallel waves or single-agent slice, gates the result with architecture-reviewer and plan-verifier in parallel (AC -> task -> test -> commit matrix), shows the findings to the user and runs one bounded fix round with one re-review. Starts FROM an approved plan; spec-creator and implementation-planner run before it. Never pushes, merges or opens a PR, and commits only when asked. Use when the user types /run-plan ("run the plan", "execute docs/plans/<x>.md", "запусти план").
argument-hint: "plan:<path> [approve] [mode:multi|single] [commit:wave] [max-fix:0|1]"
disable-model-invocation: true
---

# Run Plan: approved plan → reviewed code

You are the **orchestrator** in the main session. The spec (`spec-creator`) and the plan
(`implementation-planner`) already exist; this skill does not write or change either. You do not
implement or review yourself: you dispatch `implementer`, `architecture-reviewer` and `plan-verifier`
agents and keep only their short reports, so your context stays small.

## Arguments
| Token | Meaning | Default |
|---|---|---|
| `plan:<path>` | The plan file. **Required**; if missing, ask for it and stop. | — |
| `approve` | The user approves the plan now: set its status line to `Status: approved (by the user, <date>, via /run-plan)` before starting. | off |
| `mode:multi` / `mode:single` | Override the plan's execution mode (say so in the report). | the plan's `Execution mode` |
| `commit:wave` | After each wave (or the single slice) passes self-verify, make one conventional commit, e.g. `feat(client): <wave summary> (T1, T2; AC-1, AC-3)`, no Co-Authored-By. | off: no commits |
| `max-fix:0` / `max-fix:1` | Fix rounds after the review gate. `0` = report only. | `1` |

State your reading of the arguments in one line before starting.

## Guardrails
- **Approved inputs only.** The plan's status line must say `approved` (or `approve` was passed). The
  spec named in the plan's `Source:` must have `Status: approved`, unless the plan's Decisions record
  that the user chose to plan against a draft. Otherwise stop and say what is missing.
- **Never** push, merge, open a PR, change a spec, or set a spec to `implemented`. At the end, suggest
  that the user sets `Status: implemented` once plan-verifier reports COMPLETE.
- **At most 5 agents at once.** Larger waves run in batches of 5.
- **Disjoint owned paths.** Never run two implementers whose owned paths overlap at the same time.
- **Lean context.** Keep the plan path, the task blocks and each agent's final report; never paste an
  agent transcript back.
- **One fix round.** After the gate, one fix round and one re-review; after that, fix only critical
  findings and regressions introduced by the fixes, and list everything else for the user.

## Step 0: read the plan
Read the plan. Check the guardrail statuses. Extract every task: `T-id`, `Action`, `Satisfies` (AC ids),
`Module`, `Type`, `Skills to use`, `Owned paths`, `Depends-on`, `Known gotchas`, `Acceptance`. Read
the execution mode from `## Overview`, the waves from `## Parallel waves` (multi-agent) or the order
and checkpoints from `## Single-agent slice` (single-agent). If a task has no `Satisfies:` or names
an AC that is not in the spec, stop: the plan must go back to implementation-planner. Print one
line: "<N> tasks, <mode>, <M> waves; fix rounds max <k>".

## Step 1: implement
**Multi-agent.** For each wave in order (a task starts only when its `Depends-on` are done):
1. Spawn one `implementer` per task of the wave in one message (at most 5; split bigger waves).
   Give each its full task block, the spec path, and the other tasks' owned paths so it stays in its lane.
2. Wait for the batch and collect the reports (files changed, checks run, acceptance).
3. A task that reports blocked or failing: retry it once with the failure in the brief, or ask the
   user; never start a task that depends on a red one.
4. With `commit:wave`, commit the wave's files after all its tasks are green.

**Single-agent.** Spawn one `implementer` with the whole `Single-agent slice` (order, union of owned
paths, checkpoints) and every task block. It runs the checkpoints itself. With `commit:wave`, commit
once at the end.

## Step 2: review gate (parallel, read-only)
Collect the changed-file set from the implementer reports and `git status --short` / `git diff
--name-only` against the branch base. Spawn in one message:
- `architecture-reviewer` with the changed-file list → findings with severity and a PASS/FAIL verdict;
- `plan-verifier` with the spec path, the plan path and the changed-file list → the traceability
  matrix, the AC → task → test → commit matrix and "Open before merge".

## Step 3: findings → user → one fix round
1. Build the backlog: architecture findings with severity critical or high; plan-verifier rows that
   are MISSING or PARTIAL; AC rows open before merge. Medium, low and info findings are listed, not fixed.
2. If the backlog is empty, go to Step 4.
3. Show the backlog to the user (id, severity or status, `file:line`, one line each) and ask: fix all,
   fix selected, or stop. Do not fix anything the user waives.
4. With `max-fix:1`: group the chosen items by owned path into non-overlapping fix tasks and dispatch
   one `implementer` per group ("fix exactly these findings in these files, stay in scope,
   self-verify"). Then re-review only the touched files once: `architecture-reviewer` on them, and
   `plan-verifier` only for the rows that were open.
5. After the re-review, fix only critical findings and regressions the fixes introduced (same
   procedure, no further rounds). Everything still open goes to the report for the user.

## Step 4: final report
```
## Run plan: <feature>
- Plan: <path> (approved) · Spec: <path> (<Spec ID>) · Mode: <mode> · Waves: <n>
- Implemented: <T-ids> · Self-verify: green | failing (<detail>) · Commits: <hashes | none>
### Review gate
- architecture-reviewer: PASS | FAIL (critical <n>, high <n>)
- plan-verifier: COMPLETE | INCOMPLETE (PASS <n>/<total>; open ACs: <ids>)
### Fix round
- fixed: <ids> · waived by the user: <ids> · still open (needs a human): <ids or "none">
### Next
- /workflow-retro to review this run's cost and parallelism (manual)
- /pr-self-review before any push (not pushed, by design)
- the user sets the spec to `implemented` when plan-verifier reports COMPLETE
```

## When you cannot proceed
A missing or unapproved plan or spec, a task without AC ids, an implementer blocked on something only
a person can decide: stop and say exactly what is needed. "Blocked here, need X" is a valid result;
a half-run reported as complete is not.
