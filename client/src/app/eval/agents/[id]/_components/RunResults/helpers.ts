import type { EvalExpectation, EvalPairKind, EvalPairVerdict, FindingCategory } from "@devdigest/shared";
import { MAX_TERM_LENGTH } from "./constants";

/** What the case-fix dialog can propose for one expectation. */
export type FixMode = "setCategory" | "addTerm" | "changeCategory";

/** A concrete change to one expectation of a case. */
export type ExpectationChange =
  | { kind: "category"; category: FindingCategory }
  | { kind: "term"; term: string };

/**
 * @param markdown A finding's rationale or suggestion.
 * @returns The distinct inline code spans in order of appearance; fenced blocks are skipped.
 */
export function codeSpans(markdown: string | null | undefined): string[] {
  if (!markdown) return [];
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, " ");
  const found: string[] = [];
  for (const m of withoutFences.matchAll(/(`+)([^`\n]+?)\1/g)) {
    const span = (m[2] ?? "").trim();
    if (span && span.length <= MAX_TERM_LENGTH && !found.includes(span)) found.push(span);
  }
  return found;
}

/**
 * @param kind The pair kind.
 * @returns The verdict its action stores: a match or violation is marked wrong, a near-miss correct.
 */
export function verdictForKind(kind: EvalPairKind): EvalPairVerdict {
  return kind === "near_miss" ? "actually_correct" : "wrong_issue";
}

/**
 * @param verdict The stored verdict of the pair.
 * @param expectation The live expectation being fixed.
 * @param findingCategory The category of the actual finding.
 * @returns The proposals to offer. A near-miss with another category proposes the finding's
 *   category; one with the same category failed must_mention and proposes a term; a wrong
 *   issue proposes a term or another category.
 */
export function fixModes(
  verdict: EvalPairVerdict,
  expectation: EvalExpectation,
  findingCategory: FindingCategory,
): FixMode[] {
  if (verdict === "actually_correct") {
    return expectation.category !== findingCategory ? ["setCategory"] : ["addTerm"];
  }
  return ["addTerm", "changeCategory"];
}

/**
 * @param expected The live case's expected output.
 * @param index The expectation to change.
 * @param change The change to apply.
 * @returns A new expected output, or null when the index is unknown, the term is blank or already present.
 */
export function applyChange(
  expected: EvalExpectation[],
  index: number,
  change: ExpectationChange,
): EvalExpectation[] | null {
  const current = expected[index];
  if (!current) return null;
  let next: EvalExpectation;
  if (change.kind === "category") {
    next = { ...current, category: change.category };
  } else {
    const term = change.term.trim();
    if (!term || current.must_mention.includes(term)) return null;
    next = { ...current, must_mention: [...current.must_mention, term] };
  }
  return expected.map((e, i) => (i === index ? next : e));
}

/**
 * @param ms A duration in milliseconds, or null.
 * @returns Seconds with one decimal, or null.
 */
export function formatSeconds(ms: number | null | undefined): string | null {
  if (ms == null) return null;
  return (ms / 1000).toFixed(1);
}
