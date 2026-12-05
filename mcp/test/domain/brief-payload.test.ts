import { describe, expect, it } from 'vitest';
import { briefHeadline, briefNext, buildBriefPayload } from '../../src/domain/brief-payload.js';
import { briefRecord, briefState } from '../fixtures/api-responses.js';

describe('buildBriefPayload', () => {
  it('keeps the intent snapshot and reduces the blast snapshot to summary, degraded, reason', () => {
    const rec = briefRecord();
    const full = {
      ...rec,
      brief: {
        ...rec.brief,
        blast: { summary: 's', degraded: true, reason: 'no_data' as const, changed_symbols: [1], downstream: [2] } as never,
      },
    };
    const p = buildBriefPayload(briefState({ brief: full }));
    expect(p.brief?.intent).toEqual(rec.brief.intent);
    expect(p.brief?.blast).toEqual({ summary: 's', degraded: true, reason: 'no_data' });
    expect(p.truncated_by_budget).toBeUndefined();
  });

  it('passes the history through unchanged (AC-110)', () => {
    const rec = briefRecord();
    const history = {
      history: [{ pr_number: 7, title: 't', merged_at: '2026-11-01T00:00:00.000Z', author: 'a', files_overlap: ['x.ts'], notes: 'n' }],
    };
    const p = buildBriefPayload(briefState({ brief: { ...rec, brief: { ...rec.brief, history } } }));
    expect(p.brief?.history).toEqual(history);
    expect(Object.keys(p.brief?.blast ?? {}).sort()).toEqual(['degraded', 'reason', 'summary']);
  });

  it('returns a null brief with the generating flag when nothing is stored', () => {
    expect(buildBriefPayload({ brief: null, generating: true })).toEqual({ generating: true, brief: null });
  });

  it('under budget pressure shortens strings and list tails, keeps every field and flags it', () => {
    const rec = briefRecord();
    const big = briefState({
      brief: {
        ...rec,
        brief: {
          ...rec.brief,
          summary: 's'.repeat(6000),
          risks: { risks: Array.from({ length: 6 }, () => ({ ...rec.brief.risks.risks[0]!, explanation: 'e'.repeat(3000) })) },
        },
      },
    });
    const p = buildBriefPayload(big, { maxChars: 3000 });
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(3000);
    expect(p.truncated_by_budget).toBe(true);
    expect(Object.keys(p.brief ?? {}).sort()).toEqual(Object.keys(buildBriefPayload(big).brief ?? {}).sort());
    expect(p.brief?.summary.endsWith('…')).toBe(true);
  });

  it('measures the payload with the flag included, down to a tiny budget', () => {
    const p = buildBriefPayload(briefState(), { maxChars: 700 });
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(700);
    expect(p.truncated_by_budget).toBe(true);
  });
});

describe('briefHeadline and briefNext', () => {
  const ref = { repo: 'a/b', pr: 7 };
  const where = { webUrl: 'http://w', repoId: 'r1', number: 7 };

  it('counts singular and plural', () => {
    const rec = briefRecord();
    const one = briefState({
      brief: { ...rec, brief: { ...rec.brief, risks: { risks: [rec.brief.risks.risks[0]!] }, review_focus: [rec.brief.review_focus[0]!] } },
    });
    expect(briefHeadline(one, ref)).toBe('PR brief of a/b PR #7: 1 risk · 1 review focus item.');
  });

  it('points to the Overview when there is no brief', () => {
    expect(briefNext({ brief: null, generating: false }, where)).toContain('http://w/repos/r1/pulls/7');
  });
});
