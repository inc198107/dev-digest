# mcp — Insights

> Lessons for this module, written via `/engineering-insights`. Read before working here.
> One entry = one actionable fact a cold reader can apply: `YYYY-MM-DD · area · what to do — why`.
> If it is obvious to anyone reading the code, do not write it. Add new entries; rewrite or delete
> an existing one only after verifying in the session that it is obsolete, and note the evidence.

## What Works
<!-- Approaches and solutions that worked here. -->

## What Doesn't Work
<!-- Dead ends and anti-patterns. The most skipped section and the most valuable one. -->
- 2026-12-02 · result shape (`presentation/result.ts`, spike G3) · Check what the model actually sees in a live Claude Code session before choosing a result shape — a token A/B (shape B +2812 vs A +3294 tokens) only proved Claude sees one representation, not which; Claude Code 2.1.334 showed only `structuredContent`, dropping the `<untrusted>` marker and `Next:` hints, which forced the switch to text-only.
- 2026-12-02 · `.mcp.json` launch checks · Prove a new launch config with a local JSON-RPC handshake over stdin (`initialize` + `notifications/initialized`, then `tools/list`) before any `claude -p` run — the spike burned 7 of its 10 headless runs on a `${CLAUDE_PROJECT_DIR}` config that never connected (`CONNECTION_CLOSED`).
- 2026-12-03 · live check of a changed tool · Run `/mcp` → `devdigest` → Reconnect before testing a changed tool in the same Claude Code session — the server process started with the session keeps the old code (tsx reads sources at launch): `get_blast_radius` kept the stub description and answers until the reconnect.

## Codebase Patterns
<!-- Conventions and architectural decisions not stated in CLAUDE.md or README.md. -->
- 2026-12-02 · `src/infrastructure/api-views.ts` · Type each zod 4 response schema as `z.ZodType<PortView>` and add `Assert<Fits<SharedType, PortView>>` checks when a contract or view changes — drift between the zod 3 shared contract, the port view and the adapter then fails `npm run typecheck` without importing shared at runtime.
- 2026-12-03 · `domain/blast-payload.ts` (`MAX_DATA_CHARS`) · Assemble the payload with every conditional flag set (`truncated_by_budget`, `has_more`) before measuring it against the budget — measuring without the flag let the final payload exceed the cap by the flag's length (`budgets.test.ts` failed once).
- 2026-12-05 · adding a field to a tool payload (`get_pr_brief` `history`) · Add it in three places — the `*View` type in `application/ports.ts`, the zod schema in `infrastructure/api-views.ts` and the builder in `domain/*-payload.ts` — the zod schema silently strips unknown keys, so a field missing there vanishes from the payload with no error.
- 2026-12-05 · read-only tools (`tools/get-pr-brief.ts`) · Resolve the PR with `lookupPull` and `sync: false` — a read-only tool must not trigger a GitHub sync; an unsynced PR then returns `pr_not_found`.
- 2026-12-05 · budget tests with a tiny `maxChars` (`test/contract/budgets.test.ts`) · Keep the forced budget above the payload's field skeleton (~535 chars for `get_pr_brief`) — below it the truncation path cannot be reached and the test fails for the wrong reason.

## Tool & Library Notes
<!-- Dependency quirks: versions, flags, platform issues. -->
- 2026-12-02 · zod 4.6.7 `z.uuid()` (`tools/get-findings.ts` `run_id`) · Use v4-shaped ids in fixtures (`11111111-1111-4111-8111-111111111111`) or `z.guid()` for lenient input — `z.uuid()` checks the RFC version/variant bits, so `00000000-0000-0000-0000-000000000001` fails; real run ids are `gen_random_uuid()` v4 and pass.
