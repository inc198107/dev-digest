# e2e — Insights

> Lessons for this module, written via `/engineering-insights`. Read before working here.
> One entry = one actionable fact a cold reader can apply: `YYYY-MM-DD · area · what to do — why`.
> If it is obvious to anyone reading the code, do not write it. Add new entries; rewrite or delete
> an existing one only after verifying in the session that it is obsolete, and note the evidence.

## What Works
<!-- Approaches and solutions that worked here. -->

## What Doesn't Work
<!-- Dead ends and anti-patterns. The most skipped section and the most valuable one. -->

## Codebase Patterns
<!-- Conventions and architectural decisions not stated in CLAUDE.md or README.md. -->

## Tool & Library Notes
<!-- Dependency quirks: versions, flags, platform issues. -->
- 2026-12-02 · agent-browser 0.45 on Windows (`run.ts` `execFile`) · `lib/resolve-bin.ts` now auto-picks `%APPDATA%/npm/node_modules/agent-browser/bin/agent-browser-win32-<arch>.exe` when `AGENT_BROWSER_BIN` is unset (the env var still overrides); `execFile("agent-browser")` cannot start the npm `.cmd` shim and failed every step with `spawn agent-browser ENOENT`; `agent-browser install` (Chrome for Testing, ~205 MB) is still needed once (replaces 2026-11-27: `./scripts/e2e.sh` without the env var went from 0/9 to 6/9 flows, the 3 failures being the known 02/04/05 locator issues).
- 2026-11-27 · agent-browser 0.45 locators, specs 02/04/05/08 · Write `wait --text` against the rendered text and click only elements with a role: CSS `text-transform: uppercase` makes `wait --text Cost` fail on the `COST` header, and `find text "<PR title>" click` reports "No element found" on the non-semantic PR row `div`, while a `role=button` card (`SkillCard`) and `find role button click --name …` work. Flows 02/04/05 fail this way on a clean `HEAD` (76b40cf) too, so CI's unpinned `npm i -g agent-browser` breaks them as well.
- 2026-11-27 · Running one flow against the dev stack · `npm test` has no flow filter, so a single flow was run with a throwaway script that execs `agent-browser` per step; on Windows it needs `shell: true` (the CLI is a .cmd shim) AND each argument quoted (`JSON.stringify`) — unquoted, `wait --text "Type at least 2 characters"` was split into words and failed while other steps passed by accident. Skills flows do not depend on the first repo, so they are safe against the dev DB.
- 2026-12-05 · debugging a failing step · Run `./scripts/e2e.sh` in the background and, while the stack is up (~20 s after start), drive `agent-browser --session dbg` against `:3100` (`snapshot -i`, `find … hover`) — `run.ts` prints only "Command failed: …", while the CLI itself names the cause (e.g. "covered by <div> at its click point", "none match name").
- 2026-12-19 · agent-browser 0.45 `scroll` in the studio · Scroll with `eval "document.querySelector('main').scrollBy(0, 440)"` — pages scroll inside the shell's `<main>`, so `agent-browser scroll` leaves the view where it was and reports no error.
- 2026-12-19 · agent-browser 0.45 on the "Show only conflicts" switch (multi-agent results) · Click it with `find role switch click --name "Show only conflicts"` — `find text "Show only conflicts" click` hits the label, prints Done and does not toggle.

## Recurring Errors & Fixes
<!-- Error message → cause → fix. -->
- 2026-11-21 · scripts/e2e.sh · Check `e2e/node_modules` and a global `agent-browser` BEFORE running the script — it boots Postgres + API + web (~1 min) and only then runs `cd e2e && npm test`, which fails with `"tsx" is not recognized as an internal or external command` (garbled cp866 on a RU-locale console) when e2e deps are missing; fix: `cd e2e && npm install`, plus `npm i -g agent-browser && agent-browser install`.
- 2026-11-27 · `scripts/e2e.sh` while `./scripts/dev.sh` runs · Restart the dev web server (`next dev` :3000) after an e2e run — e2e.sh starts a second `next dev` in the same `client/` folder (shared `.next`), and afterwards :3000 served `200` pages whose route chunks were `404` (`/_next/static/chunks/app/agents/%5Bid%5D/page.js`), so pages stayed on their skeleton with no console error; touching the page file did not bring the chunk back.
- 2026-12-05 · PR list flows (`10-pr-brief-empty`) · "7 elements have role "link", but none match name …" right after `wait --load networkidle` → the PR rows render after network idle (the list waits on a GitHub sync that 404s for the seeded `acme/payments-api`); add `wait --text "<PR title>"` before acting on a row, as flow 02 does.
- 2026-12-05 · `find role link click --name "<PR title>"` · "Element '@eN' is covered by <div> at its click point" → the title link was an inline box in a clipped ellipsis cell; fixed by `display: block` + clipping on `rowLink` (`client/src/app/repos/[repoId]/pulls/styles.ts`).
- 2026-12-05 · dev web after `./scripts/e2e.sh` · PR list shows "Cannot reach the DevDigest engine at http://localhost:3101" on :3000 → the e2e `next dev` rebuilt the shared `client/.next` with `NEXT_PUBLIC_API_BASE` = :3101; restart the dev web (same cause as the 2026-11-27 entry above).

## Session Notes
<!-- Dated session summaries: what was done, what was learned. -->
- 2026-11-27 · Skills Lab (spec `specs/skills.md`) · Added `08-skills` (skills grid → side preview → editor: linked agent + version history); it passes in `./scripts/e2e.sh` (5/8 overall, the 3 failures are the pre-existing agent-browser 0.45 issue above). The drawer's "Used by" link was not clickable via `find text` either, so the flow reaches the agent link from the editor text instead. (replaces 2026-11-27 Open Question: the flow was run this session)
- 2026-11-27 · `08-skills` · Added the Stats tab (subtitle text) and the community drawer (Add skill → "Search community skills…" → hint text, no query typed, so no GitHub call); 20/20 steps green against the dev stack.
- 2026-12-05 · PR Brief (spec `specs/SPEC-02-pr-why-risk-brief.md`) · Added `10-pr-brief-empty` (PR list → title link → Overview "PR Brief" region + "Generate brief" button, hover only, no LLM key); `./scripts/e2e.sh` 7/10 — flow 10 green, 02/04/05 still the known agent-browser 0.45 locator failures.
- 2026-12-19 · Multi-Agent Review (spec `specs/multi-agent-review.md` SPEC-06, AC-148/AC-149) · Added `11-multi-agent-review` (sidebar link → `/multi-agent` → "Run a Multi-Agent Review" → select "#482 · …" → 4 seeded agent cards → hover only on "Run multi-agent review (4)"); `SearchableSelect` trigger and options do match `find role button --name`. (replaces 2026-12-18 and its Open Question: flow 11 passed in `./scripts/e2e.sh` on merged main 4195753, 9/11, 02 and 05 failed)

## Open Questions
<!-- What is still unclear. -->
- 2026-12-19 · flows 02/05 · Is 05 a race rather than a locator problem? On 4195753 flow 04 passed and 05 failed on the identical step `find text "Add rate limiting…" click`, which both run right after `wait --url /pulls` without waiting for the rows; try `wait --text "<PR title>"` before it. 02 still needs `wait --text` against the rendered "COST" header. (replaces 2026-12-05: 04 no longer fails)
