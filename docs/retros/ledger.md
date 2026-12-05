# Workflow Retro Ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Cost uses per-model rates verified via the `claude-api` skill at retro time (rates drift).

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-05 | pr-self-review-project-context | 34 sonnet (full 18 lanes + 7 re-runs; re-review 8 + 1) | 644 + 14.86M cache-read + 3.50M cache-write → 158k | 80.9% | 396 s full · 61 s re-review | 1.61x full · 1.37x re-review | n/a (rates not verified) | reviewer-prompt.md: require `filesReviewed` + `coverage` and the open-every-file procedure — 6 lanes answered `[]` unread, 7 re-runs cost 5.45M tokens |
