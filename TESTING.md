# Testing & CI strategy

DevDigest is several independent packages (no workspace), so testing is organised
as **one suite per package**, each with its own CI workflow, runner, and path
filter. A package's suite runs only when that package (or a package it depends
on at type-check time) changes.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that
can break in that layer — one happy path plus the edge that actually matters per
workflow — and deliberately skips the rest. Concretely:

- **Test behaviour at the seams**, not implementation details. Routes, adapters,
  contracts, the review pipeline, the rendered component.
- **Mock the outside world.** LLMs, GitHub, and git are stubbed via
  `server/src/adapters/mocks.ts` so unit tests are hermetic and key-free.
- **One real integration per data-backed workflow**, against a real Postgres —
  not a mock DB — because the bugs there live in SQL, migrations, and wiring.
- **A few end-to-end browser flows** over the *main* user journeys, on seeded
  data, with no LLM in the loop.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Suite map

| Suite | Package | Kind | Runner | Workflow | Docker? |
|-------|---------|------|--------|----------|---------|
| client | `client/` | component / unit (jsdom) | vitest | `client.yml` | no |
| server-unit | `server/` | unit (hermetic) | vitest | `server-unit.yml` | no |
| server-integration | `server/` | integration (real Postgres) | vitest | `server-integration.yml` | **yes** |
| reviewer-core | `reviewer-core/` | unit (engine) | vitest | `reviewer-core.yml` | no |
| mcp | `mcp/` | unit + contract (stdio MCP server, API stubbed) | vitest | `mcp.yml` | no |
| e2e web | `e2e/` | browser e2e (deterministic) | agent-browser + `run.ts` | `e2e-web.yml` | yes (stack) |
| evals | `evals/` | LLM evals of skills, agents and `CLAUDE.md` routing | vitest + Claude Agent SDK | `evals.yml` | CI only (LiteLLM proxy) |

## What each suite covers

**client** — components render and react to interaction (React Testing Library
+ jsdom). `fetch` is mocked; no API, DB, or browser. Covers the PR-review
surface (list, diff, findings, run controls) and the agent editor.

**server-unit** — the DB-free majority: adapters, prompt assembly, grounding,
repo-intel ranking & indexing, pricing, route smoke. The `typecheck` job also
runs on Windows, which doubles as the `@ast-grep/napi` prebuilt gate (install
fails there if the win32 prebuilt is missing).

**server-integration** — the `*.it.test.ts` files. Each starts a real Postgres
(pgvector) via testcontainers, builds the Fastify app, migrates + seeds, and
drives routes end-to-end: reviews + run lifecycle (incl. grounding), agents CRUD,
repo-intel symbol clamping, pulls comments, settings models. They self-skip when
Docker is unavailable.

**reviewer-core** — the pure engine: `toReview` selection, prompt construction,
and a `run` with a stubbed model → grounded findings. No DB / GitHub / FS.

**mcp** — the stdio MCP server `devdigest` (`mcp/`, npm). Hermetic: the DevDigest API is
replaced by a fake fetch, the clock and sleep are fakes. Covers domain rules (findings payload,
untrusted marker, severity), the run waiter, resolvers, the six tools, and `contract/` tests that
drive the real server through an in-memory MCP client and a spawned stdio process (tool list,
annotations, instruction and size budgets, stdout carrying only JSON-RPC, exit on stdin close). No
network, no Docker, no LLM. CI installs `server/` deps first because the shared contracts resolve
`zod` 3 from `server/node_modules` at type-check time.

**e2e web** — see `e2e/README.md`. Deterministic agent-browser flows over the
main journeys (boot → PR list → PR detail; agents) against a real seeded stack.
No `chat`, no model key.

**evals** — not code tests: they check the Claude Code harness itself (`.claude/skills/`,
`.claude/agents/`, `CLAUDE.md`). Each case gives a model a prompt and grades the answer against
practices with an LLM judge (skills, agents) or asserts the session trace (workflow: which files were
read, which subagent or skill was used). Results are probabilistic, so judge a change by a series
(`pnpm eval:repeat … -n 5`, `pnpm eval:delta`), not by one run. In CI, `evals.yml` runs only the evals
of the skills and agents a PR changes, on OpenRouter (secret `OPENROUTER_API_KEY`): skill and agent
evals block the PR, workflow evals only report. Locally they run on the Claude Code subscription,
with no key. See `evals/README.md`.

## Running locally

```sh
# per package
cd client        && pnpm test           # + pnpm typecheck
cd reviewer-core && npm test
cd mcp          && npm ci && npm test && npm run typecheck

# server — the unit/integration split (see note below)
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'   # unit, no Docker
cd server && pnpm exec vitest run .it.test                      # integration, needs Docker
cd server && pnpm test                                          # both
cd server && pnpm verify:l06                                    # Eval Pipeline gate (SPEC-05), no model calls

# harness evals (Claude Code subscription; costs model time, not part of the test lanes)
cd evals && pnpm install && pnpm eval:quality      # static checks, no model calls
cd evals && pnpm exec vitest run skills/<name>/    # or agents/<name>/, workflow/

# browser e2e (needs the full stack + agent-browser CLI)
./scripts/dev.sh
npm i -g agent-browser && agent-browser install
cd e2e && npm install && npm test
```

`pnpm verify:l06` runs these checks, and none of them calls a model:
- `specs/eval-pipeline.md` exists.
- Tests for scoring: same file plus overlapping lines matches, `must_not_flag` lowers precision, and the scorer makes no network call.
- A run reviews its frozen case snapshot: editing a case after the start changes nothing.
- The server and client copies of the eval Zod contracts are structurally identical (`test/eval-shared-parity.test.ts`).
- The eval migrations and routes, through the `*.it.test.ts` files. These skip themselves without Docker.
- `tsc --noEmit` on the server.

## Conventions

- **Integration tests end in `*.it.test.ts`.** The unit lane excludes that glob
  (`vitest run --exclude '**/*.it.test.ts'`); the integration lane selects only
  it (`vitest run .it.test`). A DB-backed test that imports `test/helpers/pg.ts`
  must use the `.it.test.ts` suffix.
- **`server/package.json` is `skip-worktree`** (a local variant diverges from the
  committed file). CI therefore invokes the split with
  `pnpm exec vitest run …` rather than relying on committed `test:unit` /
  `test:integration` scripts.
- **Integration tests that build the app use `offlineOverrides()`** (`server/test/helpers/offline.ts`): a
  `MockSecretsProvider` with no keys and a mocked `openrouter` that answers the PR-intent classifier, so a review
  run never reaches OpenRouter or GitHub or reads the developer's `~/.devdigest/secrets.json`. Pass the test's own
  providers as the argument; they win over the defaults.
- **Eval runs in tests.** The eval executor runs detached from the request, so tests inject
  `ContainerOverrides.evalBackground` and await its task instead of polling the status, and use a counting fake
  `openrouter` provider to assert how many model calls a run made (`server/test/eval-runs.it.test.ts`).
- **429 on a route-level rate limit** is checked on a bare `Fastify()` with `@fastify/rate-limit` registered
  `global: false` (`server/test/eval-runs-routes.test.ts`); `NODE_ENV=test` turns the global limit off (see `server/README.md`, Environment).
- **Hermetic by default.** Reach for `src/adapters/mocks.ts` (MockLLMProvider,
  MockGitClient) rather than real network/keys.
- **E2E specs are deterministic batch JSON** (`e2e/specs/*.flow.json`) using
  only `--url` / `--text` / `find` locators — never the AI `chat` command.
- **CI is path-filtered per package.** Cross-package source aliases are encoded
  in each workflow's `paths:` (e.g. `reviewer-core/**` triggers `server-unit`
  because the server type-checks against `../reviewer-core/src`).
- **`server/clones/**` is runtime data** (git-ignored) and never collected by
  any suite.
