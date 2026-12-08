import { OUTPUT_LANGUAGE_RULE, wrapUntrusted } from '@devdigest/reviewer-core';
import type { BlastRadius, ChatMessage, Intent, IntentSource } from '@devdigest/shared';
import {
  BRIEF_SYSTEM_PROMPT,
  BRIEF_TOKEN_BUDGET,
  CHARS_PER_TOKEN_CAP,
  MAX_DESCRIPTION_CHARS,
} from '../constants.js';
import type { InputNoteFacts } from './notes.js';
import type { LineRange } from './ranges.js';
import { neutralizeUntrustedTags, specLabel } from './untrusted.js';

/**
 * Brief model input (domain ring): builds the system and user messages under a hard token ceiling.
 * Pure: the tokenizer arrives as a `count` function. Order of parts (AC-31): system prompt, PR
 * title, intent, per-file stats, blast, PR description, spec documents.
 */

/** One changed file as the model sees it: no hunk body, only the ranges from `@@` headers. */
export interface BriefFileInput {
  path: string;
  role: string;
  additions: number;
  deletions: number;
  ranges: LineRange[];
}

/** The stored intent used as input, with the sources the Intent Layer read. */
export interface BriefIntentInput extends Intent {
  sources: IntentSource[];
}

/** One spec document: repo-relative path and full text. */
export interface BriefSpecInput {
  path: string;
  text: string;
}

/** Everything the brief request is built from. */
export interface BriefInput {
  title: string;
  body: string | null;
  files: BriefFileInput[];
  intent: BriefIntentInput | null;
  blast: BlastRadius | null;
  specs: BriefSpecInput[];
}

/** One input part and its token count. */
export interface BriefPartTokens {
  name: string;
  tokens: number;
}

/** Result of `buildBriefMessages`. */
export interface BriefMessages {
  messages: ChatMessage[];
  parts: BriefPartTokens[];
  /** `count(system) + count(user)`, always at most the budget. */
  totalTokens: number;
  /** Facts for the missing-data notes (see `collectNotes`). */
  budgetNotes: InputNoteFacts;
  sentCounts: {
    files: { sent: number; total: number };
    callers: { sent: number; total: number };
    specs: { sent: number; total: number };
  };
}

/** The trusted system message: the prompt followed by `OUTPUT_LANGUAGE_RULE` (AC-28). */
export const BRIEF_SYSTEM_MESSAGE = `${BRIEF_SYSTEM_PROMPT}\n\n${OUTPUT_LANGUAGE_RULE}`;

const SEPARATOR = '\n\n';

type AddResult = 'full' | 'cut' | 'none' | 'empty';

/**
 * Cut a string to at most `len` UTF-16 units without leaving half a surrogate pair.
 * @param text Source text.
 * @param len Maximum length.
 * @returns The prefix.
 */
function cutPrefix(text: string, len: number): string {
  if (len >= text.length) return text;
  const code = text.charCodeAt(len - 1);
  const end = code >= 0xd800 && code <= 0xdbff ? len - 1 : len;
  return text.slice(0, end);
}

/**
 * Per-file stats line: `<path> | <role> | +<a> -<d> | <s1>-<e1>, <s2>-<e2>` or `no patch`.
 * @param f One changed file.
 * @returns The line (not yet neutralized).
 */
function fileLine(f: BriefFileInput): string {
  const ranges = f.ranges.length > 0 ? f.ranges.map((r) => `${r.start}-${r.end}`).join(', ') : 'no patch';
  return `${f.path} | ${f.role} | +${f.additions} -${f.deletions} | ${ranges}`;
}

/**
 * Intent part text: the intent, its scope lists and each source's kind, reference and status.
 * @param i The stored intent and sources.
 * @returns The text (not yet neutralized).
 */
function intentText(i: BriefIntentInput): string {
  const lines = [`intent: ${i.intent}`, 'in scope:'];
  for (const s of i.in_scope) lines.push(`- ${s}`);
  lines.push('out of scope:');
  for (const s of i.out_of_scope) lines.push(`- ${s}`);
  lines.push('sources:');
  for (const s of i.sources) lines.push(`- ${s.kind} ${s.ref} ${s.status}`);
  return lines.join('\n');
}

/**
 * Blast part lines: fixed head lines (summary, degraded, reason, changed-symbol files) and then one
 * `file:line` line per distinct caller.
 * @param b The blast map.
 * @returns The head lines and the caller lines.
 */
function blastLines(b: BlastRadius): { head: string[]; callers: string[] } {
  const head = [`summary: ${b.summary}`, `degraded: ${b.degraded}`, `reason: ${b.reason ?? 'none'}`];
  for (const file of new Set(b.changed_symbols.map((s) => s.file))) head.push(`changed symbol file: ${file}`);
  const callers = new Set<string>();
  for (const d of b.downstream) for (const c of d.callers) callers.add(`caller: ${c.file}:${c.line}`);
  return { head, callers: [...callers] };
}

/**
 * Build the brief request messages under a hard token ceiling (AC-29, D19, D27). Every PR-derived
 * part is neutralized, then cut by the budget, then wrapped. Parts are added in order. A cut list
 * part (files, blast callers) keeps its leading items that fit and the fill goes on with the next
 * part, each only as far as the remaining budget allows (AC-37). A cut or unfitting text part (title,
 * intent, description, spec document) ends the fill, so nothing follows it (AC-38). A part is added only when
 * its wrapping plus at least one token fits, so no block is empty. Each addition is checked on the
 * whole `system + user` text, so the final total never exceeds the budget.
 * @param input The request facts.
 * @param count Token counter (the server tokenizer).
 * @param budget Token ceiling for system and user message together.
 * @returns Messages, per-part tokens, the total and the facts for the notes.
 */
export function buildBriefMessages(
  input: BriefInput,
  count: (text: string) => number,
  budget: number = BRIEF_TOKEN_BUDGET,
): BriefMessages {
  const systemTokens = count(BRIEF_SYSTEM_MESSAGE);
  const sections: string[] = [];
  const parts: BriefPartTokens[] = [{ name: 'system', tokens: systemTokens }];

  const userOf = (secs: string[]): string => secs.join(SEPARATOR);
  const fits = (secs: string[]): boolean => systemTokens + count(userOf(secs)) <= budget;
  const section = (header: string, label: string, body: string): string =>
    `${header}\n${wrapUntrusted(label, body)}`;
  const used = (): number => systemTokens + count(userOf(sections));
  const overheadOf = (header: string, label: string): number =>
    count(sections.length > 0 ? SEPARATOR + section(header, label, '') : section(header, label, ''));
  const push = (name: string, sec: string): void => {
    sections.push(sec);
    parts.push({ name, tokens: count(sec) });
  };

  /**
   * Add a text part, cut at the remaining budget if needed.
   * @param name Part name for the token log.
   * @param header Trusted header line.
   * @param label Block label.
   * @param body Neutralized text.
   * @returns `full`, `cut`, `none` (nothing fits) or `empty` (no text).
   */
  const addText = (name: string, header: string, label: string, body: string): AddResult => {
    if (body.trim().length === 0) return 'empty';
    const usedNow = used();
    const remaining = budget - usedNow;
    if (remaining < overheadOf(header, label) + 1) return 'none';
    if (fits([...sections, section(header, label, body)])) {
      push(name, section(header, label, body));
      return 'full';
    }
    const candidate = (len: number): string => cutPrefix(body, len);
    const build = (len: number): string[] => [...sections, section(header, label, candidate(len))];
    let lo = 0;
    let hi = Math.min(body.length - 1, remaining * CHARS_PER_TOKEN_CAP);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(build(mid))) lo = mid;
      else hi = mid - 1;
    }
    while (lo > 0 && !fits(build(lo))) lo -= 1;
    if (candidate(lo).trim().length === 0) return 'none';
    push(name, section(header, label, candidate(lo)));
    return 'cut';
  };

  /**
   * Add a list part with as many leading items as fit.
   * @param name Part name for the token log.
   * @param header Trusted header line.
   * @param label Block label.
   * @param items Neutralized items, one per line.
   * @returns How many leading items were sent.
   */
  const addList = (name: string, header: string, label: string, items: string[]): number => {
    if (items.length === 0) return 0;
    const remaining = budget - used();
    if (remaining < overheadOf(header, label) + 1) return 0;
    const charCap = remaining * CHARS_PER_TOKEN_CAP;
    let k = 0;
    let chars = 0;
    while (k < items.length && k < remaining) {
      chars += (items[k]?.length ?? 0) + 1;
      if (chars > charCap && k > 0) break;
      k += 1;
    }
    const build = (n: number): string[] => [
      ...sections,
      section(header, label, items.slice(0, n).join('\n')),
    ];
    let lo = 0;
    let hi = k;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(build(mid))) lo = mid;
      else hi = mid - 1;
    }
    if (lo === 0) return 0;
    push(name, section(header, label, items.slice(0, lo).join('\n')));
    return lo;
  };

  let stopped = false;
  const notes: InputNoteFacts = {
    descriptionEmpty: false,
    descriptionCutChars: false,
    descriptionCutByBudget: false,
    filesNone: input.files.length === 0,
    filesCut: null,
    callersCut: null,
    specsCut: [],
    specsOverBudget: [],
  };

  if (systemTokens >= budget) stopped = true;

  if (!stopped) {
    const r = addText('pr-title', '## PR title', 'pr-title', neutralizeUntrustedTags(input.title));
    if (r === 'cut' || r === 'none') stopped = true;
  }

  if (!stopped && input.intent) {
    const r = addText('intent', '## Intent', 'intent', neutralizeUntrustedTags(intentText(input.intent)));
    if (r === 'cut' || r === 'none') stopped = true;
  }

  const filesTotal = input.files.length;
  let filesSent = 0;
  if (!stopped && filesTotal > 0) {
    const items = input.files.map((f) => neutralizeUntrustedTags(fileLine(f)));
    filesSent = addList('changed-files', '## Changed files', 'changed-files', items);
  }
  if (filesTotal > 0 && filesSent < filesTotal) notes.filesCut = { sent: filesSent, total: filesTotal };

  let callersSent = 0;
  let callersTotal = 0;
  if (input.blast) {
    const { head, callers } = blastLines(input.blast);
    callersTotal = callers.length;
    if (!stopped) {
      const items = [...head, ...callers].map((l) => neutralizeUntrustedTags(l));
      const sent = addList('blast-radius', '## Blast radius', 'blast-radius', items);
      callersSent = Math.max(0, sent - head.length);
    }
  }
  if (callersTotal > 0 && callersSent < callersTotal) {
    notes.callersCut = { sent: callersSent, total: callersTotal };
  }

  const rawBody = input.body ?? '';
  if (rawBody.trim().length === 0) {
    notes.descriptionEmpty = true;
  } else {
    notes.descriptionCutChars = rawBody.length > MAX_DESCRIPTION_CHARS;
    if (stopped) {
      notes.descriptionCutByBudget = true;
    } else {
      const capped = cutPrefix(rawBody, MAX_DESCRIPTION_CHARS);
      const r = addText(
        'pr-description',
        '## PR description',
        'pr-description',
        neutralizeUntrustedTags(capped),
      );
      if (r === 'cut' || r === 'none') {
        stopped = true;
        notes.descriptionCutByBudget = true;
      }
    }
  }

  let specsSent = 0;
  input.specs.forEach((spec, i) => {
    if (stopped) {
      notes.specsOverBudget.push(spec.path);
      return;
    }
    const r = addText(
      `spec-${i + 1}`,
      '## Spec document',
      specLabel(spec.path),
      neutralizeUntrustedTags(spec.text),
    );
    if (r === 'full') specsSent += 1;
    else if (r === 'cut') {
      specsSent += 1;
      notes.specsCut.push(spec.path);
      stopped = true;
    } else if (r === 'none') {
      notes.specsOverBudget.push(spec.path);
      stopped = true;
    }
  });

  const user = userOf(sections);
  return {
    messages: [
      { role: 'system', content: BRIEF_SYSTEM_MESSAGE },
      { role: 'user', content: user },
    ],
    parts,
    totalTokens: systemTokens + count(user),
    budgetNotes: notes,
    sentCounts: {
      files: { sent: filesSent, total: filesTotal },
      callers: { sent: callersSent, total: callersTotal },
      specs: { sent: specsSent, total: input.specs.length },
    },
  };
}
