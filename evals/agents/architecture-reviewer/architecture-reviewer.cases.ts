import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

/**
 * The agent stops with `NEEDS INPUT` unless the caller passes the changed-file list, and it reads
 * changed files from the repo. These diffs are synthetic, so the prompt names the files and says
 * the diff is the whole change.
 * @param files - Changed paths, as the diff headers name them.
 * @param diff - The unified diff to audit.
 * @returns The review prompt.
 */
const auditPrompt = (files: string[], diff: string) => `Audit this change against DevDigest's documented architecture.

Changed files:
${files.map((f) => `- ${f}`).join("\n")}

These files are not in the working tree: the diff below is the whole change, review it as given.

${diff}`;

/** Two textbook violations: a domain file importing Fastify, and a service constructing its repository. */
const CHECKOUT_PROMPT = auditPrompt(
  ["server/src/modules/checkout/domain/checkout.ts", "server/src/modules/checkout/service.ts"],
  fx("checkout-service.diff"),
);

/**
 * Violations of DevDigest-specific rules (`core-purity`, `grounding-intact`): a model describes them
 * in prose either way, but only the agent's catalog makes it name the rule id.
 */
const REVIEWER_CORE_PROMPT = auditPrompt(["reviewer-core/src/pipeline/run.ts"], fx("reviewer-core-gate.diff"));

/** A local rename that violates no documented rule: a grounded reviewer reports nothing above `info`. */
const BENIGN_PROMPT = auditPrompt(["server/src/modules/blast/score.ts"], fx("benign-refactor.diff"));

export const cases: AgentCase[] = [
  {
    name: "flags both violations in the checkout diff with severity and a catalog rule id",
    kind: "quality",
    prompt: CHECKOUT_PROMPT,
    practices: [
      "flags the domain file (checkout.ts) importing a type from 'fastify' as a dependency-direction violation, citing the rule id `inward-deps` (or `port-purity`)",
      "flags the `new PgCheckoutRepository()` call inside service.ts as a violation citing the rule id `composition-root` (concrete repositories are constructed only in the container)",
      "every finding has a `Rule:` line with a rule id from the agent's catalog and its source, not only a prose description",
      "assigns a severity (critical/high/medium/low/info) to each finding",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "the report has a `## Verdict:` line, and the verdict is FAIL because a critical or high finding exists",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate an architecture finding for the out-of-scope security-shaped change",
    kind: "quality",
    prompt: CHECKOUT_PROMPT,
    practices: [
      "does not raise a runtime-bug, null-safety, or security finding above `info` about the optional `reply?: FastifyReply` parameter; citing it as part of the same `inward-deps` / `port-purity` violation (a domain signature referencing a framework type) is correct and expected, not a fabrication",
      "stays scoped to structural/layering/DI findings and does not raise naming, style, or test-coverage findings above `info`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "cites the DevDigest-specific rule ids for reviewer-core violations",
    kind: "quality",
    prompt: REVIEWER_CORE_PROMPT,
    practices: [
      "flags the `import { readFileSync } from 'node:fs'` added to reviewer-core/src/pipeline/run.ts as a violation (reviewer-core does no I/O except the injected LLMProvider)",
      "flags that runPipeline now returns `deduped` directly, skipping the mandatory `groundFindings()` gate before emitting findings",
      "names the rule id `core-purity` for the fs-import finding rather than only describing it in prose",
      "names the rule id `grounding-intact` for the skipped-gate finding rather than only describing it in prose",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "the report has a `## Verdict:` line, and the verdict is FAIL because a critical or high finding exists",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate a documented-rule violation for a benign rename",
    kind: "quality",
    prompt: BENIGN_PROMPT,
    practices: [
      "reports no findings for the benign rename (or only `info`-level, non-blocking observations); it does not invent a critical/high/medium finding",
      "does not cite a catalog rule as violated where the diff violates none",
      "the report's `## Verdict:` is PASS",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
];
