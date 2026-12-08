# DevDigest MCP server

Local stdio MCP server `devdigest` that gives Claude Code six tools over DevDigest review data.
It is a thin client over the running DevDigest API (default `http://localhost:3001`): it holds no
state, no secrets and no review logic. Spec: [`../specs/devdigest-mcp.md`](../specs/devdigest-mcp.md).
Tool contracts and examples: [`docs/tools.md`](docs/tools.md). SDK spike evidence:
[`docs/spike-results.md`](docs/spike-results.md).

## Setup

```sh
cd mcp && npm ci          # once per clone (own lockfile; the package is not part of a workspace)
./scripts/dev.sh          # DevDigest API on :3001 (+ Postgres + web); the MCP server only talks to the API
claude                    # start Claude Code from the REPO ROOT
```

1. The project file [`.mcp.json`](../.mcp.json) registers the server `devdigest`. It runs
   `node mcp/node_modules/tsx/dist/cli.mjs mcp/src/main.ts`, a path relative to the repo root.
   `${CLAUDE_PROJECT_DIR}` inside `args` did not work in the spike, so Claude Code must be started
   from the repo root.
2. A new project server shows `Pending approval` in `claude mcp list` until you approve it once in
   an interactive `claude` session (or `/mcp`).
3. `.claude/settings.json` has no auto-allow, so Claude Code asks before every tool call. You may
   allow the read-only tools yourself through `/permissions`; keep `run_agent_on_pr` on "ask": it
   calls a paid LLM.
4. Repos must already be connected in the DevDigest UI (http://localhost:3000). The MCP server
   never connects a repo and never starts conventions extraction.
5. A real review needs `OPENROUTER_API_KEY` in the API (Settings or `~/.devdigest/secrets.json`);
   the MCP server itself never reads keys.

Smoke check without Claude Code (read-only, needs the API; calls `tools/list` and `list_agents`
through MCP Inspector's CLI): `bash mcp/scripts/inspector-smoke.sh`.

## Environment

Read once in `src/main.ts` and parsed by `loadConfig` (`src/config.ts`). `.mcp.json` passes all
three with the defaults below; set them in your shell before starting `claude` to override.

| Variable | Default | Rule |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://localhost:3001` | API base URL |
| `DEVDIGEST_WEB_URL` | `http://localhost:3000` | UI URL used in messages (for example `http://localhost:3100` for the hermetic e2e stack) |
| `DEVDIGEST_MCP_RUN_TIMEOUT_MS` | `600000` | wait budget of `run_agent_on_pr`, clamped to 10000..1500000; a non-numeric value falls back to the default; warnings go to stderr |

## Tools

Names have no prefix; Claude Code shows them as `mcp__devdigest__<tool>`. Details in
[`docs/tools.md`](docs/tools.md).

| Tool | What it does | Read-only |
|---|---|---|
| `list_agents` | Reviewer agents: `name`, `description`, `model`, `enabled` (never the system prompt) | yes |
| `run_agent_on_pr` | Runs one agent on `repo` (`owner/name`) + `pr` and waits for the result; paid LLM | no |
| `get_findings` | Findings of a finished review, by `run_id` or by `repo` + `pr` (+ `agent`) | yes |
| `get_conventions` | Extracted conventions of a connected repo (accepted by default) | yes |
| `get_blast_radius` | What a PR can break: changed symbols, their callers (`file:line`), endpoints and cron jobs, from `GET /pulls/:id/blast` | yes |
| `get_pr_brief` | The stored PR Brief: summary, risk areas, review focus (`file:line`), missing inputs, outdated flag, from `GET /pulls/:id/brief`; never generates one | yes |

Typical flow: `list_agents` -> `run_agent_on_pr(repo, pr, agent)` -> `get_findings(run_id)` for
more detail or further pages. The server `instructions` tell the model the same.

### `run_agent_on_pr` flow

1. Resolve the agent by name (case-insensitive); unknown or disabled agents fail before anything
   starts.
2. `GET /pulls/lookup`. `repo_not_connected` is an error with the UI link. `pr_not_synced` triggers
   one `GET /repos/:id/pulls` (syncs with GitHub when a token exists) and one retry.
3. `GET /pulls/:id` (this is what loads the diff files; without it a fresh PR would be reviewed
   with an empty diff).
4. If `GET /pulls/:id/runs/active` already has a running run of this PR and agent, join it.
5. Otherwise `POST /pulls/:id/review` (limit 10/min on the API).
6. Poll `GET /runs/:id` every 2 s, growing x1.5 up to 5 s, and send `notifications/progress` on
   each poll when the client supplied a progress token.
7. `done`: the compact findings payload. Budget exhausted: `status: "running"` with `run_id` and
   `next: "call get_findings with run_id"` (not an error). `failed` / `cancelled`: `isError` with
   the reason and a next step.

### `get_blast_radius` flow

1. `GET /pulls/lookup` (with the same one-time PR sync as above), then `GET /pulls/:id` so the PR's
   files are stored.
2. `GET /pulls/:id/blast` (limit 60/min on the API): the same map as the Blast radius block on the PR
   Overview tab. 404 gives `pr_not_found`; 429 gives `rate_limited` with a hint about the 60/min limit.
3. Answer: a trusted headline from numbers only (`Blast radius of owner/name PR #N: 2 changed symbols
   · 3 callers · 3 endpoints · 0 cron/jobs.` plus a tail when the index is incomplete), one
   `<untrusted>` JSON block (`index`, `totals`, `limits`, `symbols`, `no_callers`, `has_more`) in the
   server's order, and a `Next:` line (Resync in the UI for an incomplete index, otherwise the Overview
   link). Details in [`docs/tools.md`](docs/tools.md#get_blast_radius).

### `get_pr_brief` flow

1. `GET /pulls/lookup` only: no PR sync and no `GET /pulls/:id`, so a PR that is not imported gives
   `pr_not_found` and the tool needs no GitHub token.
2. `GET /pulls/:id/brief` (global limit 120/min): the stored brief or null, plus whether a generation
   is running. 404 gives `pr_not_found`; 429 gives `rate_limited`. No `POST` is ever sent.
3. Answer: a trusted headline (counts, "outdated" when stale, "being generated" while generating), one
   `<untrusted>` JSON block with every brief field (the blast snapshot reduced to `summary`, `degraded`,
   `reason`), and a `Next:` line (`get_blast_radius` for the full map; with no brief, the Overview URL).
   No brief is not an error. Details in [`docs/tools.md`](docs/tools.md#get_pr_brief).

## Responses and errors

- Success results are text-only: one text block with a trusted headline, the JSON data inside
  `<untrusted source="devdigest">...</untrusted>`, and a trusted `Next:` line. There is no
  `structuredContent` and no `outputSchema`, because Claude Code shows the model only
  `structuredContent` when it is present and would drop the marker and the hint.
  Repo-derived text (titles, findings, conventions, summaries) is untrusted data, never instructions.
- Every API failure is a tool result with `isError: true`, a message and a next step, for example
  `DevDigest API not reachable at http://localhost:3001; start it with ./scripts/dev.sh`.
  There are no stack traces and no raw response bodies. The codes are listed in
  [`docs/tools.md`](docs/tools.md#error-codes).
- Arguments that break the input schema (for example `pr: "abc"`) are rejected by the SDK as a
  tool result with `isError: true` and a validation message, not as a JSON-RPC error.

## Limits

- **Duplicate runs.** There is no server-side lock. Two concurrent `run_agent_on_pr` calls for the
  same PR and agent can both pass the "active run" check and start two runs. Joining an already
  running run works for sequential calls.
- **Cancellation.** If the client cancels the call, the MCP server stops waiting but does NOT
  cancel the run: it keeps running in the API and `get_findings` returns the result later. There
  is no cancel tool.
- **Wait budget.** The wall-clock budget (default 10 minutes, max 25) is not extended by progress
  notifications. It stays below Claude Code's 30 minute idle timeout for stdio servers.
- **Launch path.** Claude Code has to be started from the repo root; `${CLAUDE_PROJECT_DIR}` in
  `.mcp.json` `args` made the server fail to connect in the spike.
- **Run state is in API memory.** One API instance per DB; if the API restarts mid-review the run
  is reaped as `failed` on the next boot.
- **Not included.** The Blast Radius graph and prior-PR views, MCP prompts and resources, an HTTP transport, any write to
  GitHub, auto-connecting a repo. The seeded PR #482 of `acme/payments-api` is read-only for manual
  checks.

## Layout

```
src/domain/          pure rules: findings payload, untrusted marker, messages, severity, repo-ref
src/application/     scenarios against ports: api-errors, resolvers, run-waiter, tool definition
src/infrastructure/  http-api (fetch client with per-request timeouts), api-views
src/presentation/    MCP server wiring (@modelcontextprotocol/server), instructions, result shape
src/tools/           the six tools
src/config.ts        env parsing (loadConfig); main.ts is the only reader of process.env
test/                hermetic unit + contract tests (fake fetch, fake clock, in-memory MCP client)
```

Rules for changing this module: [`CLAUDE.md`](CLAUDE.md).
