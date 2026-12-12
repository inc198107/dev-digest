# evals — Insights

> Lessons for this module, written via `/engineering-insights`. Read before working here.
> One entry = one actionable fact a cold reader can apply: `YYYY-MM-DD · area · what to do — why`.
> If it is obvious to anyone reading the code, do not write it. Add new entries; rewrite or delete
> an existing one only after verifying in the session that it is obsolete, and note the evidence.

## What Works
<!-- Approaches and solutions that worked here. -->
- 2026-12-12 · `agents/architecture-reviewer` "quotes the offending line verbatim" practice · When a case fails only on this practice, read the `Evidence:` lines in its `results/outputs/<run_id>/*.md` before touching the threshold — both failures of a 6/8 series were the agent writing prose (removed lines described in words, a duplicate `narrow-ports` finding for the `composition-root` root cause); tightening the Evidence rule in `.claude/agents/architecture-reviewer.md` (4322580) gave 11/12.

## What Doesn't Work
<!-- Dead ends and anti-patterns. The most skipped section and the most valuable one. -->

## Codebase Patterns
<!-- Conventions and architectural decisions not stated in CLAUDE.md or README.md. -->
- 2026-12-12 · `agents/architecture-reviewer/architecture-reviewer.cases.ts` `auditPrompt` · Give every architecture-reviewer case the changed-file list and say the diff is the whole change — the agent's hard rule answers only `NEEDS INPUT: pass the changed-file list` without it, and the fixture diffs are synthetic, so the agent otherwise spends turns looking for files that are not in the tree.

## Tool & Library Notes
<!-- Dependency quirks: versions, flags, platform issues. -->
- 2026-12-12 · `pnpm eval:repeat` on the subscription · Do not stop a quiet series as hung: a workflow case wrote nothing to `results/outputs/` for 3+ min while its Agent SDK `claude.exe` kept gaining CPU and held 10 established TCP connections, then passed; `vitest.config.ts` `testTimeout: 240_000` bounds each case anyway. Four suites (23 sessions) took ~20 min.

## Recurring Errors & Fixes
<!-- Error message → cause → fix. -->
- 2026-12-12 · `scripts/litellm-proxy.sh` in CI · `sh: 1: scripts/litellm-proxy.sh: Permission denied` (exit 126) in `pnpm proxy:up` means the file lost mode 100755 — on Windows (`core.fileMode=false`) a `git reset` followed by `git add` re-adds a new file as 100644; check with `git ls-files -s evals/scripts/` and restore with `git update-index --chmod=+x evals/scripts/litellm-proxy.sh`.
- 2026-12-12 · `src/dsl/case.ts` trace cases with `expectFilesRead`, local Windows run of `pnpm eval:workflow` · Treat their failures as a harness path bug, not a routing regression — `result.filesRead` holds Windows paths (`D:\...\server\README.md`) and both the assert and `stopWhen` use `f.includes("server/README.md")`, so all three file-read cases fail locally (and never stop early) while `records.jsonl` shows the right files read; Linux CI passes. Fix would be normalising `\` to `/` before `includes`.

## Session Notes
<!-- Dated session summaries: what was done, what was learned. -->
- 2026-12-12 · evals moved from the L06 lab into main (`feat/evals-harness`, 11b091e…3f1360e) · The course cases expected docs main does not have (`server/docs/api-contracts.md`, `reviewer-core/docs/pipeline.md`, `reviewer-core/insights/gotchas.md`) and rule ids main's agent does not use; cases now follow main's `CLAUDE.md` routing and the architecture-reviewer catalog (`inward-deps`, `composition-root`, `core-purity`, `grounding-intact`). Local series: skill 2/2, test-writer 2/2, workflow 12/12, architecture-reviewer 11/12.

## Open Questions
<!-- Unverified hypotheses; promote or delete once checked. -->
- 2026-12-12 · `src/repeat.ts` · `pnpm eval:repeat skills/unit-testing -n 1` saved only the stale-review record (`results/repeat-m-skill.json`), yet `vitest run skills/unit-testing/ -t "session"` alone passed 5/5 and wrote its record; the cause is unknown (the series output was filtered from "Repeat summary" on, so a vitest error was not seen). Rerun a missing case alone with `-t` before tuning it.
