# Output language rule (English answers)

**Status:** done
**Milestone:** M4 (L04 lab, found during the devdigest MCP acceptance)
**Modules touched:** reviewer-core · server

## Goal
Every LLM answer DevDigest stores and shows (review findings, intent, extracted conventions) is in
English, whatever the language of the code, comments, PR text or agent prompt. Without an explicit
rule a model answered a Security Reviewer run on `inc198107/dev-digest` #4 in Chinese.

## Scope
- In: one exported constant `OUTPUT_LANGUAGE_RULE` in `reviewer-core/src/prompt.ts`, appended as the
  last block of the system message of (1) every review run (`assemblePrompt`), (2) the intent
  classifier (`server/src/modules/intent/domain.ts` `buildClassifierMessages`), (3) convention
  extraction (`server/src/modules/conventions/domain.ts` `extractionPrompt`).
- Out: a configurable or per-workspace output language; translating stored findings; UI strings.

## Contract changes
None. No Zod contract, DB schema, route or score change.

## Behaviour
- Review system message order is `<agent system_prompt>`, then `INJECTION_GUARD` (unchanged,
  verbatim), then `OUTPUT_LANGUAGE_RULE`. The user message, its `<untrusted>` wrapping, grounding
  gate and score formula are unchanged.
- The rule is a static trusted string: it interpolates no PR, repo or user data, so it adds no
  injection surface. It names the human-readable fields it covers: summary, titles, rationale,
  suggestions, rules, intent.
- Intent and conventions prompts append the same constant to their own system prompt after a blank
  line; their untrusted inputs stay inside `wrapUntrusted`.

## Acceptance criteria
- [x] `assemblePrompt` system message ends with `OUTPUT_LANGUAGE_RULE`, after `INJECTION_GUARD`
      (`reviewer-core/test/prompt.test.ts`).
- [x] Convention extraction system prompt ends with the rule (`server/test/conventions-domain.test.ts`).
- [x] Live check: run `64b5a3a8…` on `inc198107/dev-digest` #4 (Security Reviewer) answered in English.
- [ ] Intent classifier: no unit test yet (the intent domain has no test file); covered only by
      reading `buildClassifierMessages`.
- [x] Documented for prompt authors in `docs/agent-prompts/README.md`.

## Open questions
- Should the output language become a workspace setting instead of a fixed English rule?
