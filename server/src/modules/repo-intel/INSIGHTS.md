# repo-intel — Insights

> Lessons for this module, written via `/engineering-insights`. Read before working here.
> One entry = one actionable fact a cold reader can apply: `YYYY-MM-DD · area · what to do — why`.
> If it is obvious to anyone reading the code, do not write it. Add new entries; rewrite or delete
> an existing one only after verifying in the session that it is obsolete, and note the evidence.

## What Works
<!-- Approaches and solutions that worked here. -->

## What Doesn't Work
<!-- Dead ends and anti-patterns. The most skipped section and the most valuable one. -->
- 2026-11-21 · pipeline/full.ts, pipeline/incremental.ts (per-file parse watchdog) · Do not count on `withTimeout(…, MAX_PARSE_MS_PER_FILE)` to stop a slow file; a real limit needs the parse off the main thread (`worker_threads`) — `parseSymbols`/`parseReferences` are synchronous, block the event loop and finish before the timer can fire (repro: 300 ms busy loop under a 50 ms `withTimeout` resolved after 300 ms, no `TimeoutError`).
- 2026-12-03 · `repository.ts` `getResolvedCallers` · Join `file_rank` with `leftJoin` + `coalesce(rank, 0)`, not `innerJoin` — the inner join silently dropped every caller in a file without a `file_rank` row (a `partial` index skips rank), so blast showed no callers at all.

## Codebase Patterns
<!-- Conventions and architectural decisions not stated in CLAUDE.md or README.md. -->
- 2026-12-03 · `service.ts` `getBlastRadius` ← `repository.ts` `tryGetIndexState` · Derive `index_partial` from `status === 'partial'` in a facade method — the state row leaves `degraded` unset for `partial`, so the persistent blast path answered `degraded: false` for an incomplete index until M4.
- 2026-12-03 · `service.ts` `persistentBlast` (cap tests) · Give each capped caller its own file or enclosing symbol in fixtures — callers are deduped by `(fromPath, enclosing symbol, declFile, symbol)`, so 25 reference lines in one file collapse into one caller and the `MAX_CALLERS_PER_SYMBOL` cap is never hit.

## Tool & Library Notes
<!-- Dependency quirks: versions, flags, platform issues. -->
- 2026-12-03 · `adapters/codeindex/extract.ts` `extractEndpoints` → `file_facts` · Skip facts of test paths when attributing endpoints — the regexes read `app.inject({ method: 'DELETE', url: '/agents/${agentId}' })` in `*.it.test.ts` as routes, and the blast hop-2 import walk reaches every test that imports `app.ts` (PR #11: 84 endpoints, 10 after `isTestPath` in `modules/blast/domain.ts`); template routes such as `POST /findings/:id/${action}` stay literal.

## Recurring Errors & Fixes
<!-- Error message → cause → fix. -->
- 2026-11-27 · `src/adapters/depgraph/index.ts` `buildEdges` · When ranks look flat, check `repo_index_state.stats.edgesWritten`; give cruise walkClone's files as plain paths relative to a forward-slash `baseDir`, never as globs or `'.'` — absolute `D:\…` paths were read as globs on Windows (ENOENT on a mangled path, swallowed: 0 edges for every repo), cruising `'.'` follows symlinks and ignores walkClone's bounds, and a glob-named path (`app/[id]/page.tsx`, even escaped as `[[]id[]]`) is expanded by a recursive readdir of its prefix that follows links and runs once per file. Glob-named files are left out (`isGlobPath`) and reached only through imports: dev-digest 0 → 380 edges (514 with them). Tests `depgraph.test.ts` (loop junctions under `src/` and the glob prefix `app/`). (replaces 2026-11-27 entries that recommended `'.'` and then literal globs: security re-review findings, both reproduced in this session)
- 2026-11-27 · `src/adapters/depgraph/index.ts` cruise options · Keep `moduleSystems: ['es6', 'cjs', 'tsd']` (no `amd`) — dependency-cruiser resolves a non-relative AMD name (`define(['x'])`) by a lexical join without realpath, so a symlink in the clone leads out of it; `depgraph.test.ts` asserts a `define(['./b'])` file yields no edge (it did before the option).

## Session Notes
<!-- Dated session summaries: what was done, what was learned. -->

## Open Questions
<!-- What is still unclear. -->
- 2026-12-03 · `decl_file` resolution through barrels · Do references that import through a barrel (`./_components/DiffTab`, `@/lib/hooks`) resolve `decl_file` to the barrel `index.ts` instead of the declaring file? Live blast of PR #11 listed `DiffTab` and the `reviews` hooks under no callers although `page.tsx` imports `DiffTab` via its barrel; the DB rows were not inspected (psql was blocked).
