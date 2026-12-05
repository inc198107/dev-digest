import { BRIEF_TOKEN_BUDGET, MAX_DESCRIPTION_CHARS } from '../constants.js';

/**
 * Missing-data notes (domain ring): the 14 texts of the spec table, built by code only
 * (AC-39, AC-40). The model never contributes to them.
 */

const BUDGET = `${BRIEF_TOKEN_BUDGET.toLocaleString('en-US')}-token budget`;

/** Facts about the input that `buildBriefMessages` knows: caps, empties and budget cuts. */
export interface InputNoteFacts {
  descriptionEmpty: boolean;
  /** The description was longer than the character cap. */
  descriptionCutChars: boolean;
  /** The non-empty description was cut, or not sent at all, because of the token budget. */
  descriptionCutByBudget: boolean;
  filesNone: boolean;
  /** Set when the per-file stats were cut by the budget. */
  filesCut: { sent: number; total: number } | null;
  /** Set when blast callers were cut by the budget. */
  callersCut: { sent: number; total: number } | null;
  /** Paths of spec documents cut by the budget. */
  specsCut: string[];
  /** Paths of spec documents not sent because the budget was used up. */
  specsOverBudget: string[];
}

/** Everything `collectNotes` needs. */
export interface NoteFacts {
  intent: 'missing' | 'older' | 'current';
  /** Reason of a degraded blast map; null when the map is not degraded. */
  blastDegradedReason: string | null;
  blastUnavailable: boolean;
  specsNone: boolean;
  /** Spec documents skipped before the budget (absent, unreadable, too large, no clone). */
  specsSkipped: { path: string; reason: string }[];
  input: InputNoteFacts;
}

/** @returns The note for a PR with no stored intent. */
export const noteIntentMissing = (): string => 'Intent: not computed for this PR';
/** @returns The note for an intent computed at another head SHA. */
export const noteIntentOlder = (): string => 'Intent: computed for an older commit';
/**
 * @param reason The blast map's degraded reason.
 * @returns The note for an incomplete blast map.
 */
export const noteBlastDegraded = (reason: string): string => `Blast radius: incomplete (${reason})`;
/** @returns The note for a blast map that could not be read. */
export const noteBlastUnavailable = (): string => 'Blast radius: unavailable';
/** @returns The note for a repo with no attached spec documents. */
export const noteSpecsNone = (): string => 'Specs: none attached for this repo';
/**
 * @param path Spec document path.
 * @param reason Why it was skipped.
 * @returns The note for a spec document that could not be read.
 */
export const noteSpecSkipped = (path: string, reason: string): string =>
  `Spec ${path}: skipped (${reason})`;
/**
 * @param path Spec document path.
 * @returns The note for a spec document cut by the budget.
 */
export const noteSpecCut = (path: string): string => `Spec ${path}: cut to fit the ${BUDGET}`;
/**
 * @param path Spec document path.
 * @returns The note for a spec document dropped because the budget was used up.
 */
export const noteSpecOverBudget = (path: string): string =>
  `Spec ${path}: skipped, over the ${BUDGET}`;
/** @returns The note for an empty PR description. */
export const noteDescriptionEmpty = (): string => 'PR description: empty';
/** @returns The note for a description cut at the character cap. */
export const noteDescriptionCutChars = (): string =>
  `PR description: cut to ${MAX_DESCRIPTION_CHARS.toLocaleString('en-US')} characters`;
/** @returns The note for a description cut by the token budget. */
export const noteDescriptionCutBudget = (): string =>
  `PR description: cut to fit the ${BUDGET}`;
/** @returns The note for a PR with no stored changed files. */
export const noteFilesNone = (): string => 'Changed files: none stored for this PR';
/**
 * @param sent Files sent.
 * @param total Files stored.
 * @returns The note for per-file stats cut by the budget.
 */
export const noteFilesCut = (sent: number, total: number): string =>
  `Changed files: ${sent} of ${total} sent (${BUDGET})`;
/**
 * @param sent Callers sent.
 * @param total Callers in the blast map.
 * @returns The note for blast callers cut by the budget.
 */
export const noteCallersCut = (sent: number, total: number): string =>
  `Blast radius callers: ${sent} of ${total} sent (${BUDGET})`;

/**
 * Build the notes of one generation, in the order of the spec table.
 * @param facts What happened during the generation.
 * @returns The notes; empty when nothing is missing.
 */
export function collectNotes(facts: NoteFacts): string[] {
  const notes: string[] = [];
  const f = facts.input;
  if (facts.intent === 'missing') notes.push(noteIntentMissing());
  if (facts.intent === 'older') notes.push(noteIntentOlder());
  if (facts.blastDegradedReason !== null) notes.push(noteBlastDegraded(facts.blastDegradedReason));
  if (facts.blastUnavailable) notes.push(noteBlastUnavailable());
  if (facts.specsNone) notes.push(noteSpecsNone());
  for (const s of facts.specsSkipped) notes.push(noteSpecSkipped(s.path, s.reason));
  for (const p of f.specsCut) notes.push(noteSpecCut(p));
  for (const p of f.specsOverBudget) notes.push(noteSpecOverBudget(p));
  if (f.descriptionEmpty) notes.push(noteDescriptionEmpty());
  if (f.descriptionCutChars) notes.push(noteDescriptionCutChars());
  if (f.descriptionCutByBudget) notes.push(noteDescriptionCutBudget());
  if (f.filesNone) notes.push(noteFilesNone());
  if (f.filesCut) notes.push(noteFilesCut(f.filesCut.sent, f.filesCut.total));
  if (f.callersCut) notes.push(noteCallersCut(f.callersCut.sent, f.callersCut.total));
  return notes;
}
