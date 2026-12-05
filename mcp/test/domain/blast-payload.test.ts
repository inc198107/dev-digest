import { describe, expect, it } from 'vitest';
import { blastHeadline, blastNext, buildBlastPayload, MAX_ITEM_CHARS } from '../../src/domain/blast-payload.js';
import { blast } from '../fixtures/api-responses.js';

describe('buildBlastPayload', () => {
  it('keeps the server order and lists symbols without callers separately', () => {
    const p = buildBlastPayload(blast());
    expect(p.symbols.map((s) => s.symbol)).toEqual(['chargeCard', 'formatMoney']);
    expect(p.no_callers).toEqual(['legacyHelper (src/payments/legacy.ts)']);
    expect(p.has_more).toBe(false);
    expect(p.truncated_by_budget).toBeUndefined();
  });

  it('formats callers as "path:line name"', () => {
    expect(buildBlastPayload(blast()).symbols[1]?.callers).toEqual(['src/routes/receipt.ts:8 renderReceipt']);
  });

  it('keeps a same-named symbol of another file in no_callers', () => {
    const view = blast({
      changed_symbols: [
        { name: 'chargeCard', file: 'src/payments/charge.ts', kind: 'function' },
        { name: 'chargeCard', file: 'src/other/charge.ts', kind: 'function' },
      ],
      downstream: [blast().downstream[0]!],
    });
    expect(buildBlastPayload(view).no_callers).toEqual(['chargeCard (src/other/charge.ts)']);
  });

  it('flattens and shortens repo-derived strings', () => {
    const view = blast({
      downstream: [
        {
          symbol: 'a\nb',
          file: 'f'.repeat(500),
          callers: [{ name: 'x', file: 'y', line: 1 }],
          total_callers: 1,
          endpoints_affected: [],
          crons_affected: [],
        },
      ],
    });
    const s = buildBlastPayload(view).symbols[0]!;
    expect(s.symbol).toBe('a b');
    expect(s.file.length).toBeLessThanOrEqual(MAX_ITEM_CHARS);
  });

  it('cuts by budget, keeps at least one symbol and says so', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      symbol: `fn${i}`,
      file: `src/f${i}.ts`,
      callers: [{ name: 'c', file: `src/c${i}.ts`, line: i + 1 }],
      total_callers: 1,
      endpoints_affected: [],
      crons_affected: [],
    }));
    const full = buildBlastPayload(blast({ downstream: many }), { maxChars: 100_000 });
    expect(full.symbols).toHaveLength(30);
    const cut = buildBlastPayload(blast({ downstream: many }), { maxChars: 900 });
    expect(cut.symbols.length).toBeGreaterThanOrEqual(1);
    expect(cut.symbols.length).toBeLessThan(30);
    expect(cut.has_more).toBe(true);
    expect(cut.truncated_by_budget).toBe(true);
    expect(JSON.stringify(cut).length).toBeLessThanOrEqual(900);
    expect(buildBlastPayload(blast({ downstream: many }), { maxChars: 1 }).symbols).toHaveLength(1);
  });
});

describe('blastHeadline and blastNext', () => {
  const ref = { repo: 'acme/payments-api', pr: 482 };
  const where = { webUrl: 'http://w', repoId: 'r1', number: 482 };

  it('uses plural and singular forms', () => {
    expect(blastHeadline(blast(), ref)).toBe(
      'Blast radius of acme/payments-api PR #482: 3 changed symbols · 3 callers · 2 endpoints · 1 cron/jobs.',
    );
  });

  it.each([
    ['index_partial', 'is partial'],
    ['index_failed', 'failed'],
    ['flag_off', 'switched off'],
    ['repo_too_large', 'too large'],
    ['no_data', 'no index yet'],
  ] as const)('words the %s reason', (reason, text) => {
    expect(blastHeadline(blast({ degraded: true, reason }), ref)).toContain(text);
  });

  it('suggests resync for fixable reasons and a plain link otherwise', () => {
    expect(blastNext(blast({ degraded: true, reason: 'no_data' }), where)).toContain('Resync');
    expect(blastNext(blast({ degraded: true, reason: 'repo_too_large' }), where)).not.toContain('Resync');
    expect(blastNext(blast(), where)).toBe('the same map is on the PR Overview tab: http://w/repos/r1/pulls/482');
  });
});
