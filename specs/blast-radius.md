# Blast Radius

**Status:** approved
**Milestone:** M4
**Modules touched:** server · client · mcp

## Goal
A reviewer sees the diff but not what else in the repository the change can break. Blast Radius
shows, for a pull request: (1) the symbols declared in the files the PR changes, (2) who calls
them (`file:line`), and (3) which HTTP endpoints and cron/job tasks may depend on that code. It is
delivered twice: as a "Blast radius" block on the PR Overview tab, and as a real MCP tool
`get_blast_radius` that returns the same map as text. There is no LLM in the flow: the map is read
from the persistent repo-intel index and grouped deterministically.

## Scope
- In:
  - new API route `GET /pulls/:id/blast` in a new server module `server/src/modules/blast/`
    (pure mapper, ports, service, thin route); one call of the repo-intel facade
    `getBlastRadius(repoId, changedFiles)` per request;
  - extension of the `BlastRadius` contract in both copies of `@devdigest/shared` (D1);
  - repo-intel facade fixes needed by the map: per-symbol caller cap, honest `degraded`/`reason`,
    declaring file excluded from its own callers, reverse-import walk of `BFS_DEPTH` hops for
    endpoints and cron jobs (D5), endpoint/cron facts also on the clone-scan fallback;
  - client block `BlastRadiusCard` on the Overview tab under `IntentCard`: summary bar, collapsible
    symbol tree, GitHub links, endpoint and cron chips, empty states, an index-quality badge and a
    resync button (the badge and the button are implemented and unit-tested even though the demo
    does not show the incomplete-index state);
  - real MCP `get_blast_radius` replacing the registered stub (same route, same map as text);
  - documentation (server, repo-intel, client and mcp READMEs, `mcp/docs/tools.md`,
    `specs/devdigest-mcp.md`).
- Out:
  - Prior PRs accordion (no good local data source, needs a new contract; D17);
  - Graph view (Tree/Graph toggle): optional, a separate task (T11) done only if everything else is
    green by 2026-12-05 and the user agrees (D12); not part of the required acceptance;
  - a new e2e flow (the states are covered by RTL tests and a server integration test; D18);
  - changes to `extractEndpoints`/`extractCrons`, the indexing pipeline, `INDEXER_VERSION`, DB
    migrations;
  - endpoints declared in the changed files themselves (visible in the diff) and filtering symbols
    by touched hunks;
  - LLM summaries, persisting the map or a `PrBrief` in the DB;
  - changing the semantics of `getIndexState`/`tryGetIndexState` and refactoring the DI debt of
    `RepoIntelService`.

## Contract changes
Contract first, then code. `server/src/vendor/shared/contracts/brief.ts` (canonical) and
`client/src/vendor/shared/contracts/brief.ts` change **identically**; the client imports with
`import type` only. No DB schema change and **no migrations**: the map reads existing repo-intel
tables (`symbols`, resolved `references`, `file_rank`, `file_facts`, `file_edges`,
`repo_index_state`) through the facade.

### `BlastRadius` (D1: the contract itself is extended)
`ChangedSymbol`, `BlastCaller` and `PrBrief` do not change (`PrBrief` composes the new
`BlastRadius`; it has no producers or consumers yet, only a fixture in
`server/test/contracts.test.ts` is updated).

```ts
/** Why a blast map is incomplete; same values as the repo-intel facade's DegradedReason. */
export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);

export const BlastTotals = z.object({
  symbols: z.number().int().nonnegative(),
  /** Sum of total_callers over downstream (a function calling two changed symbols counts twice). */
  callers: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
  crons: z.number().int().nonnegative(),
});

/** Limits the server actually applied to this map (from repo-intel constants). */
export const BlastLimits = z.object({
  max_callers_per_symbol: z.number().int().positive(),
  bfs_depth: z.number().int().positive(),
});

export const DownstreamImpact = z.object({
  symbol: z.string(),
  file: z.string(),                                   // new: declaring file
  callers: z.array(BlastCaller),                      // capped, ordered
  total_callers: z.number().int().nonnegative(),      // new: before the cap
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  totals: BlastTotals,                                // new
  degraded: z.boolean(),                              // new
  reason: BlastDegradedReason.nullable(),             // new
  indexed_sha: z.string().nullable(),                 // new
  limits: BlastLimits,                                // new
});
```

(In code the new fields carry JSDoc, not `//` comments.) `BlastDegradedReason`, `BlastTotals` and
`BlastLimits` are exported through the existing `export * from './contracts/brief.js'`.
`BlastCaller.rank` is deliberately not added: the order already carries the rank and a PageRank
float means nothing to a reader.

### Route
| Method | Path | Response | Errors |
|---|---|---|---|
| GET | `/pulls/:id/blast` | `BlastRadius` | 422 `validation_error` (not a uuid), 404 `not_found` ("Pull request not found": unknown PR or another workspace), 429 (60 per minute) |

- Module `blast`: `routes.ts` (`{ params: BlastParams, response: { 200: BlastRadius },
  config.rateLimit }`), `schemas.ts` (`BlastParams = IdParams`), `service.ts` (`BlastService`),
  `domain.ts` (pure mapper), `ports.ts`, `constants.ts`. No `repository.ts`: the module owns no
  tables. Registered with one line in `server/src/modules/index.ts`.
- The service receives its PR through a port `BlastPullSource` (an object literal in the container
  getter `blastPullSource` over `reviewRepo.getPull` / `getPrFiles`, returning plain objects, D15)
  and the facade through its own narrow port `BlastIntelSource`, structurally satisfied by
  `container.repoIntel`.
- Unchanged and reused: `GET /repos/:id/index-state`, `POST /repos/:id/resync`, `GET /pulls/:id`
  (fills `pr_files`).

### repo-intel facade (`RepoIntel.getBlastRadius`)
The signature `getBlastRadius(repoId, changedFiles)` is unchanged; the result is extended with
`totalCallers` per changed symbol, `viaFile` per caller row, `limits`, `source: 'index' | 'scan'`,
`indexedSha`, `importersByFile` (reverse import edges for hops 2..`BFS_DEPTH`), `factsByFile` on
both paths, `degraded` and `reason`. `repository.ts`: `getResolvedCallers` selects `declFile`,
adds `from_path <> decl_file`, `leftJoin`s `file_rank` with `coalesce(rank, 0)`, orders by
`from_path, line`; new `getImporters(repoId, files)`. `getIndexState`, `tryGetIndexState`,
`pipeline/*` and `INDEXER_VERSION` are not touched.

## Behaviour

### Flow
`GET /pulls/:id/blast` -> `BlastService.get(workspaceId, prId, ctx)`:
1. `pulls.getPull` (workspace-scoped); missing -> `NotFoundError('Pull request not found')`, the
   facade is not called.
2. Changed files = unique `pr_files` paths of the PR.
3. **Exactly one** call `intel.getBlastRadius(repoId, files)` (D16: always one call, also for an
   empty list; with `[]` the facade only reads the index state and returns an empty result with the
   right `degraded`/`indexedSha`/`limits`).
4. Pure `toBlastRadius(read)` groups the flat `callers` by `(viaFile, viaSymbol)`, assigns endpoints
   and cron jobs, builds `totals` and `summary` from numbers (no LLM), maps `degraded`/`reason`.
5. One info log line (D9), then the response is validated against `BlastRadius`.

On the persistent-index path only Postgres is read (symbols, resolved references, `file_rank`,
`file_facts`, `file_edges`, `repo_index_state`); the clone is not read and neither the AST nor the
import graph is rebuilt. The server has no cache (D13): a few indexed SELECTs, and a cache would
hide index updates and the log line.

### Decisions the behaviour follows
- **D2 caller cap per symbol.** Callers are grouped by `(viaFile, viaSymbol)`, sorted inside the
  group (rank desc, file asc, line asc) and `MAX_CALLERS_PER_SYMBOL` is applied per group. The
  count before the cap is `total_callers`. Fixes a defect where the cap applied to the whole flat
  list and low-ranked symbols lost all their callers.
- **D3 index quality.** `full` -> `degraded: false`. `partial` -> index data plus
  `degraded: true, reason: 'index_partial'`. `failed` -> clone-scan fallback plus `index_failed`.
  `degraded` -> fallback plus the state's `degradedReason` (else `no_data`). No state row ->
  fallback plus `no_data`. A `partial` index caused by the soft budget has no graph, no resolved
  references, no ranks and no facts: the callers list is then empty and the badge plus resync
  button explain it. `getResolvedCallers` uses a `leftJoin` on `file_rank` so a missing rank does
  not drop callers.
- **D4 declaring file is not among its own callers** (three levels): SQL `from_path <> decl_file`;
  the facade skips a reference whose calling file itself declares a same-named symbol among the
  changed files (shadowing) and groups by `(declFile, name)`, not by name; the pure mapper drops a
  caller with `caller.file === group.file` (unit-tested). Two references of one function in one
  file collapse to one caller with the smallest line.
- **D5 import walk.** Hop 1 = the files of a symbol's callers; hops 2..`BFS_DEPTH` = files that
  import them (reverse `file_edges`). Endpoints and cron jobs are assigned **to each symbol
  separately** from its own callers' files (`factsByFile`) plus the reached importers. The facade
  returns `importersByFile` and `factsByFile` for all reached files. This makes `BFS_DEPTH`
  actually applied and shows an endpoint for a helper that a route handler reaches through a
  service.
- **D6 flag off.** `REPO_INTEL_ENABLED=false` -> `reason: 'flag_off'`, the best-effort scan still
  runs. The UI shows the badge without a resync button.
- **D7 scan fallback.** Besides endpoints the fallback reads cron jobs of each caller file
  (`extractCrons`) into `factsByFile`; the same mapper serves both paths; `limits.bfs_depth = 1`
  (no edges), `source: 'scan'`, ranks are 0 so the number of callers decides.
- **D8 link sha.** `githubBlobUrl(repoFullName, indexed_sha ?? head_sha, file, line)`: the line
  numbers come from the index of that commit. Scan results have no `indexed_sha`, so `head_sha` of
  the PR is used.
- **D9 log.** `BlastService` writes one info line through the request logger (port `BlastLogger`):
  `event: 'blast_radius'`, `pr_id`, `repo_id`, `files`, `source`, `degraded`, `reason`,
  `indexed_sha`, `symbols`, `callers`, `endpoints`, `crons`, `duration_ms`. Message
  `blast radius read from the persistent repo-intel index (no parsing, no LLM)` for the index and
  `blast radius from the best-effort clone scan (index unavailable)` for the scan. No paths and no
  symbol names. API log level must be `info`.
- **D10 order.** `downstream`: rank of the best caller desc, then `total_callers` desc, `file` asc,
  `symbol` asc. Callers: rank desc, file asc, line asc. Endpoints and cron jobs: unique,
  alphabetical. `changed_symbols`: file asc, name asc. Strings are compared without locale
  (deterministic). The server sorts; UI and MCP keep the order.
- **D11 symbols without callers.** They appear only in `changed_symbols`, not in `downstream`. UI:
  one collapsed row "N symbols without callers" listing `name - file`. MCP: array `no_callers`.
- **D13 client cache.** Query key `["pr-blast", prId, headSha]`, `staleTime` 5 min,
  `refetchOnWindowFocus: false`, `retry: 1`. After a resync the client polls `index-state` until
  `updatedAt` advances (at most 2 minutes), then invalidates `["pr-blast", prId]`. Route rate
  limit: 60 per minute (the scan is expensive).
- **D14 MCP answer.** Flow: `resolvePull(sync)` -> `loadPullDetail` (fills `pr_files`, as
  `run_agent_on_pr` does) -> `GET /pulls/:id/blast`. Text-only response (no `structuredContent`, no
  `outputSchema`): a trusted headline built only from numbers, `repo` and the PR number
  ("Blast radius of owner/name PR #N: 2 changed symbols . 3 callers . 3 endpoints . 0 cron/jobs."
  plus a tail about an incomplete index); the data inside one `<untrusted>` block:
  `index {degraded, reason, indexed_sha}`, `totals`, `limits`,
  `symbols[{symbol, file, callers_total, callers: ["path:line name"], endpoints, crons}]` in server
  order, `no_callers`, `has_more`, `truncated_by_budget`; then a trusted `Next:` line (resync in
  the UI for an incomplete index, the Overview link otherwise). Arguments `repo`, `pr`;
  annotations `readOnlyHint: true`, `idempotentHint: true`, `destructiveHint: false`,
  `openWorldHint: false`; description at most 300 characters, keywords and "when to call" first.
  Unknown PR -> `pr_not_found`; 429 -> a rate-limited message with a next step. The
  `not_implemented` error code is removed.

### UI states (Overview tab, block "Blast radius" under `IntentCard`)
- **Loading:** skeleton, `role="status"`, `aria-label` from `t("loading")`.
- **Error without data:** `ErrorState` with retry; 4xx is drawn inline, not as a toast.
- **Data:** four numbers from `totals` (symbols, callers, endpoints, cron/jobs). Each symbol with
  callers is a collapsible row (chevron button with `aria-expanded`; first
  `DEFAULT_EXPANDED_GROUPS = 3` expanded) showing the symbol, its file and "N callers" or
  "20 of 37 callers" when capped. Expanded: callers as `file:line name` links (new tab,
  `rel="noopener noreferrer"`, `aria-label` that contains the visible `file:line`; plain text when
  `repoFullName` is missing), then blue endpoint chips and separate amber cron chips. A collapsed
  row lists the symbols without callers. A footnote built from `limits` (no literal limits in the
  component) explains "top N callers per symbol, endpoints and cron jobs within M import hops".
  The short `indexed_sha` (7 chars) is shown.
- **No symbols:** text `noSymbols` (never an empty block).
- **Symbols but no callers:** text `noDownstream` plus the "symbols without callers" row.
- **Degraded:** a separate badge with the text of `degraded.reason.<reason>` for each of
  `index_partial`, `no_data`, `index_failed`, `flag_off`, `repo_too_large`. A resync button
  (`POST /repos/:id/resync`) appears for `index_partial`, `no_data`, `index_failed`, not for
  `flag_off` or `repo_too_large`; waiting, error and timeout texts are separate keys.
- **Capped:** the count reads `callerCountCapped` (`{shown} of {total} callers`).
- All labels live in `client/messages/en/blast.json`; counters use ICU plural; colours are CSS
  variables only.

### Edge cases
- **Empty `pr_files`:** one facade call, empty map with the correct `degraded`/`indexed_sha`.
  The PR page loads `GET /pulls/:id` first (fills `pr_files`); MCP calls `loadPullDetail`.
- **Only non-TS files:** no symbols, so `noSymbols`; not an error.
- **New files of the PR / symbols added by the PR:** outside the index (it reflects the default
  branch at `indexed_sha`), so they are not shown; renames appear under the new path; symbols of
  deleted files are shown (useful).
- **Same-named symbols in two files:** two separate groups (grouping by `(declFile, name)`);
  endpoints and cron jobs are attributed per group.
- **`partial` without a graph:** `degraded: true, reason: 'index_partial'`, no callers; badge and
  resync explain it. `getIndexState` still treats `partial` as not degraded (another UI relies on
  it); the difference is documented, not changed.
- **Test files count as callers** (they really depend on the code).
- **Endpoint extraction sees only single-line registrations** (`app.get('/path', ...)`); multi-line
  routes are invisible, so endpoints may be fewer than reality. Attribution is per file ("may
  depend"), not per handler.
- **Windows paths:** `symbols.path` must use forward slashes like `pr_files.path`.
- **Resync completion** is detected by `updatedAt` advancing; if an incremental run changes
  nothing the client stops waiting after 2 minutes, shows the timeout text and reloads the map.
- **Scan fallback on a large clone** is expensive (ripgrep per symbol); limited by the 60/min
  route limit.
- **MCP without a GitHub token or at its rate limit:** `loadPullDetail` fails with an error that
  names the next step, like `run_agent_on_pr`.

## Acceptance criteria
Traceability: P1 = blocking course criteria, P2 = mentor comments, P3 = desirable.

- [ ] R1 (P1) The Overview tab has a "Blast radius" section under `IntentCard` with four numbers
      from `totals`: symbols, callers, endpoints, cron/jobs.
- [ ] R2 (P1, P3) Under each changed symbol with callers: its callers as `file:line` (plus the
      calling function's name), below them endpoint chips and separate cron/job chips of that
      symbol.
- [ ] R3 (P1) `file:line` is a link `githubBlobUrl(repoFullName, indexed_sha ?? head_sha, file,
      line)` opening in a new tab; its `aria-label` contains the visible `file:line`.
- [ ] R4 (P1) No callers gives a clear text (`noDownstream` or `noSymbols`), never an empty block.
- [ ] R5 (P1, P2) An incomplete or degraded index gives a separate badge with the reason text;
      `degraded` and `reason` come from the API.
- [ ] R6 (P2) `GET /pulls/:id/blast` is workspace-scoped, 404 `not_found` for an unknown or foreign
      PR, 422 for a non-uuid, `response: { 200: BlastRadius }`; the contract is changed identically
      in both copies.
- [ ] R7 (P2) Exactly one `getBlastRadius` call per request; on the persistent path no clone read
      and no index rebuild; one log line with `source: "index"` (D9).
- [ ] R8 (P2) A pure function maps the flat callers to the grouped downstream and is unit-tested;
      the declaring file is never among its own callers.
- [ ] R9 (P2) No LLM in the flow; `summary` is built from numbers.
- [ ] R10 (P2) `MAX_CALLERS_PER_SYMBOL` applies per symbol and `BFS_DEPTH` bounds the endpoint/cron
      walk; both come from `server/src/modules/repo-intel/constants.ts`, are returned in `limits`,
      and the UI derives them from the response (no literals 20 or 2 in the component).
- [ ] R11 (P1, P2) `partial` -> `degraded: true, reason: 'index_partial'`; flag off -> `flag_off`;
      `failed` -> `index_failed`; no index -> `no_data`.
- [ ] R12 (P1, P2) MCP `get_blast_radius` calls the same route and returns the same totals,
      symbols, callers, endpoints and cron jobs; follows the L04 rules (description at most 300
      characters with "when to call", bounded `repo`/`pr` schema, short text answer within the
      budgets, a helpful error for an unknown PR, `readOnlyHint: true`).
- [ ] R13 (P3) Ordering by rank (D10) comes from the server; UI and MCP keep it.
- [ ] R14 (P3) The tree collapses (chevron, "N callers" or "20 of 37 callers" on the right);
      symbols without callers sit in one collapsed row.
- [ ] R15 (P3) A resync button next to the badge; the block reloads when the index has updated.
- [ ] R16 (P3) All labels come from `client/messages/en/blast.json`, counters use ICU plural.
- [ ] R17 Documentation: this spec, the API map in `server/README.md`, `repo-intel/README.md` and
      `CLAUDE.md`, `client/README.md`, `mcp/README.md`, `mcp/docs/tools.md`,
      `specs/devdigest-mcp.md`.
- [ ] R18 (P1, P2) An open PR in the fork `inc198107/dev-digest` with a description (which subagent
      did what) and a 1-3 minute video following the scenario below.
- [ ] R19 (P3, optional, only if D12 is confirmed) Graph view with a Tree/Graph toggle. Not part
      of the required acceptance.
- [ ] Tests (by layer):
  - contract: `server/test/contracts.test.ts` (new fields required, reason enum, `PrBrief` valid);
  - facade, hermetic: `server/test/repo-intel-blast.test.ts` (per-symbol cap, partial, declaring
    file excluded, `flag_off`, `BFS_DEPTH` walk, scan facts, dedupe, empty list);
  - domain, pure: `server/test/blast-domain.test.ts` (grouping, ordering, totals, summary,
    degraded mapping, `BlastRadius.safeParse`);
  - use case, fakes: `server/test/blast-service.test.ts` (404, exactly one facade call, log line,
    no LLM);
  - route, real Postgres: `server/test/blast-route.it.test.ts` (response schema, SQL filter, cap,
    hop 2, `partial`, 404/422, clone not read);
  - client RTL: `BlastRadiusCard.test.tsx`, `helpers.test.ts`, `lib/hooks/blast.test.ts`;
  - mcp: `test/tools/get-blast-radius.test.ts`, `test/domain/blast-payload.test.ts`,
    `test/contract/tools-list.test.ts`, `test/infrastructure/http-api.test.ts`,
    `test/domain/basics.test.ts`;
  - checks: `check-boundaries.sh`, `check-shared-parity.mjs`, typecheck of server, client and mcp;
  - live: T10 on the dev stack (index `full`, at least 2 callers and 1 endpoint for the fixture PR,
    API log `source: "index"`, MCP numbers equal the block).

### Video scenario (1-3 minutes)
The incomplete-index state is **not** shown on the video (the badge and resync button are still
implemented and covered by RTL tests).

| # | Time | What to show |
|---|---|---|
| a | 0:00-0:20 | Fixture PR -> Overview -> the Blast radius block: summary on top (symbols, callers, endpoints, cron/jobs) |
| b | 0:20-0:40 | Under `rowsToSettings()` the callers as `file:line` and below them the endpoint chips (cron separate) |
| c | 0:40-1:05 | Open `settings/routes.ts:34` and `settings/feature-models.ts:45` in the editor: they call exactly the changed function, not its dependencies |
| d | 1:05-1:15 | Click a `file:line`: GitHub opens exactly that line (index sha) |
| e | 1:15-1:45 | PR `demo/blast-no-callers`: the "no downstream callers" text (the incomplete-index state is not shown) |
| f | 1:45-2:20 | Claude Code: "show the blast radius of this PR" -> `get_blast_radius`, numbers and symbols match the block |
| g | 2:20-2:40 | One sentence: the map is built from the repo-intel index built once at clone or resync (symbols, resolved references, import graph, ranks, route facts in Postgres), so a request is a few SELECTs and deterministic grouping: nothing to ask a model and nothing to re-parse; the log line `source: index` confirms it |

Fixtures (branches created and pushed by the user; the `/pr-self-review` gate applies):
`demo/blast-settings-helper` (change `rowsToSettings` in `server/src/modules/settings/helpers.ts`;
expected callers `settings/routes.ts:34` and `settings/feature-models.ts:45`, endpoints from the
one-line routes of `settings/routes.ts`) and `demo/blast-no-callers` (change `buildRunTrace` in
`server/src/platform/trace-builder.ts`, which nothing imports). Seeded PR #482 of
`acme/payments-api` is read-only and only useful for the `no_data` state.

## Open questions
- Graph view (T11): done only if all required work is green by 2026-12-05 and the user confirms;
  otherwise it stays out (D12).
- Demo branch names `demo/blast-settings-helper` and `demo/blast-no-callers` are pushed by the
  user; are they acceptable?
- Endpoint attribution is per file, so a symbol may show routes that only share a file with its
  caller. Accepted for now ("may depend" in the UI footnote); a per-handler attribution would need
  changes to `extractEndpoints`, which is out of scope.
- Prior PRs: out of scope (D17). If wanted later, an optional task over local `pull_requests` x
  `pr_files` with a new `PriorPrs` contract and a `BlastPriorPrSource` port (about half a day).
- The API log level must be `info` for the D9 line to be visible (`LOG_LEVEL`); confirm before the
  demo.

## Sources
- Plan: `docs/plans/blast-radius.md` (decisions D1-D18, requirements R1-R19, risks).
- Facade: `server/src/modules/repo-intel/README.md`, `CLAUDE.md`, `service.ts`, `repository.ts`,
  `constants.ts` (`MAX_CALLERS_PER_SYMBOL`, `BFS_DEPTH`).
- Related specs: `specs/devdigest-mcp.md`, `specs/intent-layer.md`.
