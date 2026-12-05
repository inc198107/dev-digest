import { describe, it, expect } from 'vitest';
import { OUTPUT_LANGUAGE_RULE } from '@devdigest/reviewer-core';
import type { BlastRadius } from '@devdigest/shared';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { BRIEF_SYSTEM_PROMPT, BRIEF_TOKEN_BUDGET } from '../src/modules/brief/constants.js';
import {
  BRIEF_SYSTEM_MESSAGE,
  buildBriefMessages,
  type BriefInput,
} from '../src/modules/brief/domain/input.js';
import { collectNotes, type NoteFacts } from '../src/modules/brief/domain/notes.js';
import { changedRanges } from '../src/modules/brief/domain/ranges.js';

const tok = new TiktokenTokenizer();
const count = (t: string): number => tok.count(t);
const BUDGET_LABEL = '8,000-token budget';
const SYSTEM_TOKENS = count(BRIEF_SYSTEM_MESSAGE);

const WORDS = 'lorem ipsum dolor sit amet consectetur ';
const words = (chars: number): string => WORDS.repeat(Math.ceil(chars / WORDS.length)).slice(0, chars);

function blast(callers: number): BlastRadius {
  return {
    changed_symbols: [{ name: 'foo', file: 'src/a.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'foo',
        file: 'src/a.ts',
        callers: Array.from({ length: callers }, (_, i) => ({ name: `c${i}`, file: `src/c${i}.ts`, line: i + 1 })),
        total_callers: callers,
        endpoints_affected: [],
        crons_affected: [],
      },
    ],
    summary: 'foo is called widely',
    totals: { symbols: 1, callers, endpoints: 0, crons: 0 },
    degraded: false,
    reason: null,
    indexed_sha: 'abc',
    limits: { max_callers_per_symbol: 50, bfs_depth: 2 },
  };
}

function baseInput(over: Partial<BriefInput> = {}): BriefInput {
  return {
    title: 'Add rate limiting',
    body: 'Some description',
    files: [
      { path: 'src/a.ts', role: 'core', additions: 3, deletions: 1, ranges: [{ start: 1, end: 5 }] },
      { path: 'src/a.test.ts', role: 'tests', additions: 9, deletions: 0, ranges: [] },
    ],
    intent: {
      intent: 'Limit requests',
      in_scope: ['limiter'],
      out_of_scope: ['auth'],
      sources: [{ kind: 'description', ref: 'PR description', status: 'used' }],
    },
    blast: blast(2),
    specs: [{ path: 'docs/spec-a.md', text: 'spec a text' }],
    ...over,
  };
}

function notesOf(r: ReturnType<typeof buildBriefMessages>, over: Partial<NoteFacts> = {}): string[] {
  return collectNotes({
    intent: 'current',
    blastDegradedReason: null,
    blastUnavailable: false,
    specsNone: false,
    specsSkipped: [],
    input: r.budgetNotes,
    ...over,
  });
}

function totalOf(r: ReturnType<typeof buildBriefMessages>): number {
  return r.messages.reduce((sum, m) => sum + count(m.content), 0);
}

const user = (r: ReturnType<typeof buildBriefMessages>): string => r.messages[1]!.content;

describe('changedRanges', () => {
  it('reads only @@ headers: default length 1, length 0 skipped, body lines ignored', () => {
    const patch = [
      '@@ -1,3 +10,4 @@ fn',
      ' ctx',
      '+@@ -9 +99,9 @@ fake header in the body',
      '@@ -20 +30 @@',
      '@@ -40,2 +50,0 @@',
    ].join('\n');
    expect(changedRanges(patch)).toEqual([
      { start: 10, end: 13 },
      { start: 30, end: 30 },
    ]);
    expect(changedRanges(null)).toEqual([]);
  });
});

describe('buildBriefMessages: normal cases', () => {
  it('keeps the system prompt under 1,500 tokens and ends it with OUTPUT_LANGUAGE_RULE', () => {
    expect(count(BRIEF_SYSTEM_PROMPT)).toBeLessThanOrEqual(1500);
    const r = buildBriefMessages(baseInput(), count);
    expect(r.messages[0]!.role).toBe('system');
    expect(r.messages[0]!.content.endsWith(OUTPUT_LANGUAGE_RULE)).toBe(true);
    expect(r.messages[0]!.content).not.toContain('Add rate limiting');
  });

  it('adds the parts in the AC-31 order', () => {
    const u = user(buildBriefMessages(baseInput(), count));
    const order = ['pr-title', 'intent', 'changed-files', 'blast-radius', 'pr-description', 'docs/spec-a.md'].map((l) =>
      u.indexOf(`<untrusted source="${l}">`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('puts intent text, scope items and source kind/ref/status in the intent block', () => {
    const u = user(buildBriefMessages(baseInput(), count));
    expect(u).toContain('Limit requests');
    expect(u).toContain('- limiter');
    expect(u).toContain('- auth');
    expect(u).toContain('- description PR description used');
  });

  it('lists per-file stats with role, counts and ranges, or "no patch"', () => {
    const u = user(buildBriefMessages(baseInput(), count));
    expect(u).toContain('src/a.ts | core | +3 -1 | 1-5');
    expect(u).toContain('src/a.test.ts | tests | +9 -0 | no patch');
  });

  it('sends no diff hunk body line (AC-30)', () => {
    const patch = '@@ -1,2 +1,2 @@\n+SENTINEL_BODY\n-SENTINEL_OLD';
    const input = baseInput({
      files: [{ path: 'src/a.ts', role: 'core', additions: 1, deletions: 1, ranges: changedRanges(patch) }],
    });
    const r = buildBriefMessages(input, count);
    expect(JSON.stringify(r.messages)).not.toContain('SENTINEL');
    expect(user(r)).toContain('1-2');
  });

  it('cuts per-file stats of a big PR and reports N of M', () => {
    const files = Array.from({ length: 3000 }, (_, i) => ({
      path: `src/module-${i}/file-${i}.ts`,
      role: 'core',
      additions: i,
      deletions: 1,
      ranges: [{ start: 1, end: 9 }],
    }));
    const r = buildBriefMessages(baseInput({ files }), count);
    const { sent, total } = r.sentCounts.files;
    expect(total).toBe(3000);
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(3000);
    expect(notesOf(r)).toContain(`Changed files: ${sent} of 3000 sent (${BUDGET_LABEL})`);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
  });

  it('a cut files list keeps its leading items and the fill goes on with the next parts (AC-37)', () => {
    const budget = SYSTEM_TOKENS + 600;
    const files = [
      ...['a', 'b', 'c'].map((n) => ({ path: `src/${n}.ts`, role: 'core', additions: 1, deletions: 0, ranges: [] })),
      { path: words(20_000).replace(/ /g, '-'), role: 'core', additions: 1, deletions: 0, ranges: [] },
    ];
    const r = buildBriefMessages(baseInput({ files, body: 'Short desc', specs: [] }), count, budget);
    expect(r.totalTokens).toBeLessThanOrEqual(budget);
    expect(r.sentCounts.files).toEqual({ sent: 3, total: 4 });
    expect(user(r)).toContain('src/c.ts | core');
    expect(user(r)).toContain('Short desc');
    expect(user(r)).toContain('<untrusted source="blast-radius">');
    const notes = notesOf(r);
    expect(notes).toContain(`Changed files: 3 of 4 sent (${BUDGET_LABEL})`);
    expect(notes.some((n) => n.startsWith('PR description'))).toBe(false);
  });

  it('a cut description still stops the spec documents after a cut files list', () => {
    const budget = SYSTEM_TOKENS + 900;
    const files = Array.from({ length: 3000 }, (_, i) => ({
      path: `src/m-${i}/f-${i}.ts`,
      role: 'core',
      additions: i,
      deletions: 1,
      ranges: [],
    }));
    const r = buildBriefMessages(baseInput({ files, body: words(4000), specs: [{ path: 'docs/a.md', text: 'a' }] }), count, budget);
    expect(r.totalTokens).toBeLessThanOrEqual(budget);
    expect(user(r)).not.toContain('docs/a.md');
    expect(notesOf(r)).toContain(`Spec docs/a.md: skipped, over the ${BUDGET_LABEL}`);
  });

  it('cuts blast callers and reports N of M', () => {
    const r = buildBriefMessages(baseInput({ blast: blast(5000) }), count);
    const { sent, total } = r.sentCounts.callers;
    expect(total).toBe(5000);
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(5000);
    expect(notesOf(r)).toContain(`Blast radius callers: ${sent} of 5000 sent (${BUDGET_LABEL})`);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
  });

  it('cuts a 5,000-character description to 4,000 and notes it', () => {
    const r = buildBriefMessages(baseInput({ body: words(5000) }), count);
    expect(user(r)).toContain(words(4000).slice(0, 3990));
    expect(user(r)).not.toContain(words(5000).slice(0, 4100));
    expect(notesOf(r)).toContain('PR description: cut to 4,000 characters');
  });

  it('notes an empty description and no stored files', () => {
    const r = buildBriefMessages(baseInput({ body: '  ', files: [] }), count);
    expect(user(r)).not.toContain('pr-description');
    expect(notesOf(r)).toEqual(['PR description: empty', 'Changed files: none stored for this PR']);
  });

  it('a description cut by the budget notes it and sends no spec', () => {
    const budget = SYSTEM_TOKENS + 700;
    const input = baseInput({
      body: words(4000),
      specs: [
        { path: 'docs/a.md', text: 'a' },
        { path: 'docs/b.md', text: 'b' },
      ],
    });
    const r = buildBriefMessages(input, count, budget);
    expect(r.totalTokens).toBeLessThanOrEqual(budget);
    expect(user(r)).not.toContain('docs/a.md');
    const notes = notesOf(r);
    expect(notes).toContain(`PR description: cut to fit the ${BUDGET_LABEL}`);
    expect(notes).toContain(`Spec docs/a.md: skipped, over the ${BUDGET_LABEL}`);
    expect(notes).toContain(`Spec docs/b.md: skipped, over the ${BUDGET_LABEL}`);
  });

  it('cuts the first spec that does not fit and skips the next as over budget', () => {
    const input = baseInput({
      specs: [
        { path: 'docs/big.md', text: words(60_000) },
        { path: 'docs/next.md', text: 'next' },
      ],
    });
    const r = buildBriefMessages(input, count);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
    expect(user(r)).not.toContain('docs/next.md');
    expect(notesOf(r)).toEqual([
      `Spec docs/big.md: cut to fit the ${BUDGET_LABEL}`,
      `Spec docs/next.md: skipped, over the ${BUDGET_LABEL}`,
    ]);
  });
});

describe('buildBriefMessages: hard ceiling (X3, D27)', () => {
  const dropped = (specPaths: string[]): string[] => [
    ...specPaths.map((p) => `Spec ${p}: skipped, over the ${BUDGET_LABEL}`),
    `PR description: cut to fit the ${BUDGET_LABEL}`,
    `Changed files: 0 of 2 sent (${BUDGET_LABEL})`,
    `Blast radius callers: 0 of 2 sent (${BUDGET_LABEL})`,
  ];
  const specs = [
    { path: 'docs/a.md', text: 'a' },
    { path: 'docs/b.md', text: 'b' },
  ];

  it('an enormous title leaves only the cut title block', () => {
    const title = `${words(135_000)} ${'a'.repeat(20_000)}`;
    const r = buildBriefMessages(baseInput({ title, specs }), count);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
    expect(r.totalTokens).toBe(totalOf(r));
    const u = user(r);
    expect(u).toContain('<untrusted source="pr-title">');
    for (const l of ['intent', 'changed-files', 'blast-radius', 'pr-description']) {
      expect(u).not.toContain(`<untrusted source="${l}">`);
    }
    expect(notesOf(r)).toEqual(dropped(['docs/a.md', 'docs/b.md']));
  }, 30_000);

  it('an enormous intent keeps the whole title, cuts the intent and sends nothing after', () => {
    const intent = { intent: words(100_000), in_scope: [], out_of_scope: [], sources: [] };
    const r = buildBriefMessages(baseInput({ intent, specs }), count);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
    const u = user(r);
    expect(u).toContain('Add rate limiting');
    expect(u).toContain('<untrusted source="intent">');
    expect(u).not.toContain('<untrusted source="changed-files">');
    expect(notesOf(r)).toEqual(dropped(['docs/a.md', 'docs/b.md']));
  }, 30_000);

  it('title and intent each under the budget but together over it still fit', () => {
    const input = baseInput({
      title: words(32_000),
      intent: { intent: words(32_000), in_scope: [], out_of_scope: [], sources: [] },
      specs,
    });
    const r = buildBriefMessages(input, count);
    expect(totalOf(r)).toBeLessThanOrEqual(BRIEF_TOKEN_BUDGET);
    expect(user(r)).toContain('<untrusted source="intent">');
    expect(notesOf(r)).toEqual(dropped(['docs/a.md', 'docs/b.md']));
  }, 30_000);

  it('never emits an empty block and never exceeds the budget when little room is left', () => {
    for (let extra = 0; extra <= 80; extra += 1) {
      const budget = SYSTEM_TOKENS + extra;
      const r = buildBriefMessages(baseInput(), count, budget);
      const u = user(r);
      expect(r.totalTokens).toBeLessThanOrEqual(budget);
      expect(totalOf(r)).toBeLessThanOrEqual(budget);
      expect(u).not.toMatch(/">\n\n<\/untrusted>/);
      expect(u).not.toMatch(/">\n<\/untrusted>/);
    }
    const none = buildBriefMessages(baseInput(), count, SYSTEM_TOKENS + 3);
    expect(user(none)).toBe('');
  });

  it('is deterministic: two runs give identical messages and notes', () => {
    const input = baseInput({ blast: blast(5000), body: words(4000) });
    const a = buildBriefMessages(input, count);
    const b = buildBriefMessages(input, count);
    expect(b.messages).toEqual(a.messages);
    expect(notesOf(b)).toEqual(notesOf(a));
  });
});
