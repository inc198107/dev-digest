import { describe, expect, it } from 'vitest';
import { buildFindingsPayload, type FindingsPayloadOptions } from '../../src/domain/findings-payload.js';
import { finding, maxedReview, review } from '../fixtures/api-responses.js';

const base: FindingsPayloadOptions = { repo: 'acme/payments-api', pr: 482, format: 'concise', limit: 20, offset: 0 };

describe('buildFindingsPayload', () => {
  it('builds the compact concise payload without detail fields', () => {
    const p = buildFindingsPayload(review(), base);
    expect(p).toMatchObject({
      run_id: 'run-1',
      repo: 'acme/payments-api',
      pr: 482,
      agent: 'Security Reviewer',
      status: 'done',
      verdict: 'request_changes',
      score: 72,
      has_more: false,
      next_offset: null,
    });
    expect(Object.keys(p.findings[0] ?? {}).sort()).toEqual(
      ['category', 'end_line', 'file', 'severity', 'start_line', 'title'].sort(),
    );
    expect(p.truncated_by_budget).toBeUndefined();
  });

  it('adds rationale, suggestion and rounded confidence when detailed', () => {
    const p = buildFindingsPayload(review(), { ...base, format: 'detailed' });
    expect(p.findings[0]).toMatchObject({ confidence: 0.81, rationale: expect.any(String), suggestion: expect.any(String) });
  });

  it('returns null suggestion in detailed format when absent', () => {
    const r = review({ findings: [finding({ suggestion: undefined })] });
    expect(buildFindingsPayload(r, { ...base, format: 'detailed' }).findings[0]?.suggestion).toBeNull();
  });

  it('excludes dismissed findings from items and counts', () => {
    const r = review({
      findings: [finding({ id: 'a' }), finding({ id: 'b', severity: 'CRITICAL', dismissed_at: '2026-11-21T00:00:00Z' })],
    });
    const p = buildFindingsPayload(r, base);
    expect(p.findings).toHaveLength(1);
    expect(p.counts_by_severity).toEqual({ CRITICAL: 0, WARNING: 1, SUGGESTION: 0 });
  });

  it('sorts by severity, then file, then start line', () => {
    const r = review({
      findings: [
        finding({ id: '1', severity: 'SUGGESTION', file: 'a.ts', start_line: 1 }),
        finding({ id: '2', severity: 'WARNING', file: 'b.ts', start_line: 9 }),
        finding({ id: '3', severity: 'WARNING', file: 'b.ts', start_line: 2 }),
        finding({ id: '4', severity: 'WARNING', file: 'a.ts', start_line: 50 }),
        finding({ id: '5', severity: 'CRITICAL', file: 'z.ts', start_line: 1 }),
      ],
    });
    const order = buildFindingsPayload(r, base).findings.map((f) => `${f.severity}:${f.file}:${f.start_line}`);
    expect(order).toEqual(['CRITICAL:z.ts:1', 'WARNING:a.ts:50', 'WARNING:b.ts:2', 'WARNING:b.ts:9', 'SUGGESTION:a.ts:1']);
  });

  it('counts before min_severity and filters the items', () => {
    const r = review({
      findings: [finding({ severity: 'CRITICAL' }), finding({ severity: 'WARNING' }), finding({ severity: 'SUGGESTION' })],
    });
    const p = buildFindingsPayload(r, { ...base, minSeverity: 'WARNING' });
    expect(p.counts_by_severity).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 1 });
    expect(p.findings.map((f) => f.severity)).toEqual(['CRITICAL', 'WARNING']);
  });

  it('paginates with has_more and next_offset', () => {
    const r = maxedReview(7);
    const p1 = buildFindingsPayload(r, { ...base, limit: 3 });
    expect(p1.findings).toHaveLength(3);
    expect([p1.has_more, p1.next_offset]).toEqual([true, 3]);
    const p3 = buildFindingsPayload(r, { ...base, limit: 3, offset: 6 });
    expect(p3.findings).toHaveLength(1);
    expect([p3.has_more, p3.next_offset]).toEqual([false, null]);
    expect(buildFindingsPayload(r, { ...base, limit: 3, offset: 50 }).findings).toEqual([]);
  });

  it('truncates summary and titles', () => {
    const p = buildFindingsPayload(maxedReview(1), base);
    expect(p.summary).toHaveLength(400);
    expect(p.findings[0]?.title.length).toBeLessThanOrEqual(120);
  });

  it('caps detail text at 800 characters', () => {
    const p = buildFindingsPayload(maxedReview(1), { ...base, format: 'detailed' });
    expect(p.findings[0]?.rationale).toHaveLength(800);
    expect(p.findings[0]?.suggestion).toHaveLength(800);
  });

  it('keeps 20 maxed concise findings under the 6500 character target', () => {
    const json = JSON.stringify(buildFindingsPayload(maxedReview(20), base));
    expect(json.length).toBeLessThanOrEqual(6500);
  });

  it('cuts a detailed page of 100 findings to the 20000 character budget', () => {
    const p = buildFindingsPayload(maxedReview(100), { ...base, format: 'detailed', limit: 100 });
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(20_000);
    expect(p.truncated_by_budget).toBe(true);
    expect(p.has_more).toBe(true);
    expect(p.next_offset).toBe(p.findings.length);
    expect(p.findings.length).toBeGreaterThan(1);
  });

  it('always returns at least one finding even when the budget is tiny', () => {
    const p = buildFindingsPayload(maxedReview(3), { ...base, maxChars: 10 });
    expect(p.findings).toHaveLength(1);
    expect(p.next_offset).toBe(1);
  });

  it('keeps run_id null for seeded reviews and passes newer_run_id', () => {
    const p = buildFindingsPayload(review({ run_id: null, agent_name: null }), { ...base, newerRunId: 'run-2' });
    expect(p.run_id).toBeNull();
    expect(p.agent).toBeNull();
    expect(p.newer_run_id).toBe('run-2');
  });
});
