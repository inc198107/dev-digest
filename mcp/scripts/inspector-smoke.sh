#!/usr/bin/env bash
# Read-only smoke test of the DevDigest MCP server through MCP Inspector's CLI mode.
# Requires the DevDigest API to be running (default http://localhost:3001).
# Calls only tools/list and list_agents; never run_agent_on_pr (paid LLM).
# Usage (from anywhere): bash mcp/scripts/inspector-smoke.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

export DEVDIGEST_API_URL="${DEVDIGEST_API_URL:-http://localhost:3001}"
CMD=(node mcp/node_modules/tsx/dist/cli.mjs mcp/src/main.ts)

echo "== tools/list =="
npx --yes @modelcontextprotocol/inspector --cli "${CMD[@]}" --method tools/list

echo "== tools/call list_agents =="
npx --yes @modelcontextprotocol/inspector --cli "${CMD[@]}" --method tools/call --tool-name list_agents
