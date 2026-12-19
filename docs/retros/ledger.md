# Workflow Retro Ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Cost uses per-model rates verified via the `claude-api` skill at retro time (rates drift).

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-05 | pr-self-review-project-context | 34 sonnet (full 18 lanes + 7 re-runs; re-review 8 + 1) | 644 + 14.86M cache-read + 3.50M cache-write → 158k | 80.9% | 396 s full · 61 s re-review | 1.61x full · 1.37x re-review | n/a (rates not verified) | reviewer-prompt.md: require `filesReviewed` + `coverage` and the open-every-file procedure — 6 lanes answered `[]` unread, 7 re-runs cost 5.45M tokens |
| 2026-12-19 | l07-two-features | 161 (160 + 1 nested) in 2 parallel sessions: multi-agent-review 68, export-to-ci 93; opus planners, sonnet for the rest | 4.5k + 227.1M cache-read + 14.6M cache-write → 2.26M (main threads included; deduplicated by response id) | 94% | 210 min (187 active vs 294 one after another) · self-review 36 min · 2 rebase conflicts | 2.5x sub-agents · 1.6x features | $93.89 list price ($41.10 + $52.80) | `implementer.md`: load the `unit-testing` skill and the showcase rule before writing code — 19 of 22 first-review majors were these two rules. |
