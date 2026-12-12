# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/` with a symlink at `.cursor/skills/ → ../.claude/skills` for Cursor compatibility. Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Onion rings for server/ and reviewer-core: ports, use cases, repositories, adapters, unit of work, tests per ring; enforced by dependency-cruiser, ast-grep and a hook |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [frontend-ui-architecture](frontend-ui-architecture/SKILL.md) | Frontend | Where code lives: folder layout, component placement/splitting, logic, data layer, constants, utils, import boundaries |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [unit-testing](unit-testing/SKILL.md) | Full-stack | Hermetic `*.test.ts(x)` rules: fixed clock, cleanup, mocks only at I/O boundaries, fake LLM provider, no snapshots of dynamic output, a JSDoc contract comment above every `expect`; eval cases in `unit-testing/evals/` and `evals/skills/unit-testing/` |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [pr-self-review](pr-self-review/SKILL.md) | Workflow | Pre-PR review of all local changes: routes each file to the skills above (one subagent per skill), runs onion checks, typecheck and unit tests; a critical finding blocks `gh pr create`/`merge` and `git push` via hooks |
| [run-plan](run-plan/SKILL.md) | Workflow | Manual-only executor of an approved `docs/plans/*.md`: implementer waves (≤5 at once) or a single slice, then architecture-reviewer ‖ plan-verifier (AC → task → test → commit), findings shown to the user, one fix round; never pushes |
| [workflow-retro](workflow-retro/SKILL.md) | Workflow | Manual-only retrospective of a multi-agent run: tokens, cache hit, tool calls, parallelism incl. nested sub-agents (`deep` reads subagent journals), recommendations and one row in `docs/retros/ledger.md` |

When you add a skill, add it to [pr-self-review/routing.json](pr-self-review/routing.json)
(`lanes` with the files it reviews, or `ignore`); the self-review reports skills it cannot route.

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
