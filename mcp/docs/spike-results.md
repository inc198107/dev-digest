# SDK spike results (T2)

Date: 2026-12-02. Host: Windows 11, Git Bash, Node 22, Claude Code 2.1.334 (model claude-opus-5-5).
Spike code (`mcp/spike/`, `spike_info`) was deleted at the end; at the time only a `get_blast_radius` stub stayed (since replaced by the real tool, see `tools.md`).

## Verdict

- SDK line: **v2** `@modelcontextprotocol/server` 2.4.0 (spec 2026-07-28), launched with `serveStdio` from `@modelcontextprotocol/server/stdio`.
- Claude Code 2.1.334 speaks protocol **2026-07-28** to it (see G1). No fallback to v1.x needed.
- Launch command (repo root): `node mcp/node_modules/tsx/dist/cli.mjs mcp/src/main.ts` (no `cmd /c`, no `--tsconfig`).
- Response shape: **text-only** (final, see "G3 revisited" below). The spike originally chose B (`structuredContent` + `outputSchema` + text block); manual acceptance overturned it.
- Open item for the user: `claude mcp list` shows `devdigest` as `Pending approval` until the project server is approved once (`claude` in the repo root, or `/mcp`). It was not approved from the spike (that needs a settings change outside the task); connection itself was proven headless via `--mcp-config .mcp.json`.

## Packages (must match `mcp/package.json`)

| Package | Version | Section |
|---|---|---|
| `@modelcontextprotocol/server` | ^2.4.0 (installed 2.4.0) | dependencies |
| `zod` | ^4.6.7 (installed 4.6.7) | dependencies |
| `tsx` | ^4.23.15 (installed 4.23.15) | dependencies |
| `typescript` | ^5.9.3 | devDependencies |
| `@types/node` | ^22.20.7 | devDependencies |
| `vitest` | ^2.1.9 | devDependencies |

`@modelcontextprotocol/client` 2.4.0 exists and works with `InMemoryTransport` (G5); it was tried with `npm install --no-save` and is NOT in `package.json`/lockfile. T10 adds it as a devDependency if it wants an in-memory client test.

## Gate table

| Gate | Command | Result | Evidence |
|---|---|---|---|
| G1 (a) v2 `serveStdio` | `claude -p "Call mcp__devdigest__spike_info ..." --mcp-config .mcp.json --strict-mcp-config --allowedTools mcp__devdigest__spike_info --output-format json` | PASS: tool called, marker returned | `"negotiatedProtocolVersion":"2026-07-28"`, envelope `io.modelcontextprotocol/clientInfo` = `{"name":"claude-code","title":"Claude Code","version":"2.1.334"}`, `clientCapabilities` = roots.listChanged + elicitation form/url, `"hasProgressToken":true`, marker `SPIKE_INFO_MARKER`; `num_turns` 3 |
| G1 (b) v2 `server.connect(new StdioServerTransport())` | local JSON-RPC handshake script (no claude run) | Works, but 2025 era only | `initialize` -> `"protocolVersion":"2025-11-25"`, `getClientVersion()` = the handshake clientInfo. Not tried against Claude Code because (a) passed. |
| G1 (c) v1.x | not needed | skipped | (a) succeeded |
| G1 `claude mcp list` | `claude mcp list` (repo root) | NOT connected yet: pending approval | `devdigest: node mcp/node_modules/tsx/dist/cli.mjs mcp/src/main.ts - ⏸ Pending approval (run \`claude\` to approve)`. `mcp list` accepts no `--settings`/`--mcp-config` flags. Needs the user to approve once. |
| G2 (a) no wrapper | `.mcp.json`: `command: "node"`, `args: ["mcp/node_modules/tsx/dist/cli.mjs", "mcp/src/main.ts"]` | PASS, chosen | Used in the G1 run (that run also had `--tsconfig mcp/tsconfig.json`); `--tsconfig` is not needed: tsx picks up `mcp/tsconfig.json` next to the file and shared imports are type-only (erased). Local run without it: handshake + tool call OK, exit 0 on stdin close. |
| G2 `npx tsx` / `cmd /c npx tsx` | not tried | skipped | (a) works, not needed |
| G2 `${CLAUDE_PROJECT_DIR}` in `args` (A25) | 6 headless runs with a `--mcp-config` file using `${CLAUDE_PROJECT_DIR}/mcp/...` | FAIL / not usable | Server did not connect: `CONNECTION_CLOSED: Connection closed` (same server, working with relative paths). Treat the variable as not expanded in this setup; A25 stays: Claude Code is launched from the repo root and `.mcp.json` uses relative paths. |
| G3 shape comparison | `claude -p "Call spike_a / spike_b, reply with id of last item" --mcp-config .mcp.json` (~4000-char payload) | B chosen by rule; C not run | `usage` sum (input+cache_creation+cache_read), all 3 turns: spike_info (no payload) 107231; A (text only) 110525; B (structured + text) 110043. Delta vs spike_info: A +3294, B +2812; B/A = 0.85 <= 1.15, so Claude sees one representation, not two. Last-turn context: A 38752, B 38268. Both answered correctly (`39`). |
| G4 zod 3 / 4 | `cd mcp && npm ci && npm run typecheck` | PASS (exit 0) | `import type { Agent } from '@devdigest/shared'` (zod 3.25.76 in `server/node_modules`) with zod 4.6.7 in `mcp/node_modules`; no `zod` mapping in `paths`. |
| G5 SDK API | in-memory client/server experiment (`InMemoryTransport.createLinkedPair()` + `@modelcontextprotocol/client`) and typings | All answered, see below | below |

### G3 revisited (2026-12-02): final shape is text-only

Manual acceptance in a live Claude Code 2.1.334 session showed that when a tool result carries `structuredContent`, Claude Code passes ONLY the structured JSON to the model and drops the text block. The trusted headline, the `<untrusted source="devdigest">` marker (D7) and the `Next:` hint (principle 4) therefore never reached the model. Evidence: `get_conventions(acme/payments-api)` showed the model just `{"repo":"acme/payments-api","last_scan_at":null,"total_accepted":0,"total_pending":0,"conventions":[],"has_more":false}` without the empty-list hint, and `list_agents` showed only `{"agents":[...],"total":5}`. Error results (no `structuredContent`) arrived as text correctly. The token measurement below (B/A = 0.85) only proved that the model sees one representation; it did not show which one. Decision (user-approved): successful results are a single text block, tools register no `outputSchema`, and the data shape is pinned by test-only schemas. `tools/list` shrank from 5902 to 3599 characters. The original measurement stays below for history.

### G3 caveats

The 10-run budget was spent as: 1 (G1) + 7 (6 runs on the `${CLAUDE_PROJECT_DIR}` config that failed to connect, plus 1 baseline) + 2 (A and B on the working config). So A and B have one run each and the comparison to the earlier `spike_info` run is indirect (different tool, same turn count). The rule is satisfied with margin (B is not larger than A), which would not hold if the model saw the payload twice (that would add roughly another +2.8k tokens). The 6 failed runs and the baseline (35569, no tool call) are not used. Variant C was not measured: the rule allows C only if the measurement shows the model reads `structuredContent`, and A ~ B already shows it reads one representation.

### G5 answers

- Progress token: handler context is `ServerContext` (`@modelcontextprotocol/server`); token = `ctx.mcpReq._meta?.progressToken` (typings: `BaseContext.mcpReq._meta`). Claude Code did send one (`"hasProgressToken":true`).
- Sending progress: `await ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken, progress, total, message } })`. Experiment: client `onprogress` received `{"progress":1,"total":2,"message":"m"}`.
- Cancellation: `ctx.mcpReq.signal` (AbortSignal "cancelled from the sender's side").
- Client info / protocol: on 2026-07-28 from `ctx.mcpReq.envelope` (`io.modelcontextprotocol/protocolVersion`, `.../clientInfo`); on 2025 connections `server.server.getClientVersion()` / `getNegotiatedProtocolVersion()` (both deprecated accessors).
- Tests: `InMemoryTransport.createLinkedPair()` is exported from `@modelcontextprotocol/server`; a client is in the separate package `@modelcontextprotocol/client` (`new Client({name, version})`, `client.connect(a)`, `client.listTools()`, `client.callTool(...)`, `client.getInstructions()`). Works as the in-memory test harness.
- Input schema violation (A27): the SDK returns a tool result with `isError: true` and text `Input validation error: Invalid arguments for tool prog: n: Invalid input: expected number, received string`; not a JSON-RPC -32602. Seen over stdio and in-memory. Unknown tool name: `callTool` rejects with `ProtocolError: Tool nope not found` (JSON-RPC level).
- Annotations: `registerTool(name, { description, inputSchema: z.object({...}), annotations: { readOnlyHint, idempotentHint, destructiveHint, openWorldHint } }, handler)`; `tools/list` returns them verbatim.
- Instructions: second constructor argument `new McpServer(info, { instructions })`; client sees it as `getInstructions()` and in the `initialize` result.
- Input schema JSON: `inputSchema` must be `z.object(...)` (raw shapes are deprecated). `z.number().int()` is emitted as `{"type":"integer","minimum":-9007199254740991,"maximum":9007199254740991}` plus a top-level `$schema`; account for this in the `tools/list` size budget (T10), or use `.min()/.max()` to keep it short.
- Process exit: `serveStdio` / `StdioServerTransport` close on stdin EOF; the process exited with code 0 in all local runs. stdout carries only JSON-RPC; logs go to stderr.
- Factory: `serveStdio(() => buildServer())` builds one instance per connection (plus a discarded probe instance for `server/discover`), so registration must be side-effect free.
