# run-plan

Executor for an **approved** implementation plan. It is the step after the planner in the SDD
pipeline:

```
spec-creator → spec (approved by the user)
  → implementation-planner → docs/plans/<feature>.md (approved by the user)
    → /run-plan plan:docs/plans/<feature>.md
         implementer × N (parallel waves, ≤5 at once) | implementer × 1 (single-agent slice)
         → architecture-reviewer ‖ plan-verifier (AC → task → test → commit)
         → findings shown to the user → one fix round → one re-review
         → report; then /workflow-retro (optional) and /pr-self-review before push
```

- Manual only (`disable-model-invocation: true`): the user types `/run-plan`, because it starts
  many agents and executes the plan the user approved.
- `approve` in the arguments is the user's approval of the plan; otherwise the plan's status line must
  already say `approved`.
- Never pushes, merges, opens a PR or edits specs; commits only with `commit:wave`.
- Adapted from the course reference skill (`origin/lesson-5-lab/sdd-finish`, `.claude/skills/run-plan/`)
  to this repo's agents, plan format, the 5-agent limit and the one-fix-round rule.
