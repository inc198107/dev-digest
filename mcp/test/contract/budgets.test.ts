import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agent, blast, briefRecord, briefState, convention, maxedReview, pull, repo } from '../fixtures/api-responses.js';
import { connect, type Harness } from './harness.js';

let h: Harness;

beforeAll(async () => {
  h = await connect();
  h.api.repos = [repo()];
  h.api.pulls = [pull()];
});
afterAll(async () => {
  await h.close();
});

/**
 * Calls a tool and returns what the model sees: the single text block, plus the JSON data
 * parsed from inside the untrusted marker.
 * @param name Tool name.
 * @param args Tool arguments.
 * @returns text, parsed data (undefined for errors), the error flag and block count
 */
async function call(name: string, args: Record<string, unknown>) {
  const result = await h.client.callTool({ name, arguments: args });
  const first = (result.content as Array<{ type: string; text: string }>)[0];
  const text = first?.text ?? '';
  const open = text.indexOf('<untrusted');
  const close = text.lastIndexOf('</untrusted>');
  const structured =
    open < 0 ? undefined : (JSON.parse(text.slice(text.indexOf('\n', open) + 1, close - 1)) as Record<string, any>);
  expect(result.structuredContent).toBeUndefined();
  return { text, structured, isError: result.isError === true, blocks: result.content.length };
}

describe('response budgets (text the model sees)', () => {
  it('concise get_findings on 20 maxed findings stays within 6500 chars', async () => {
    h.api.reviews = [maxedReview(20)];
    const r = await call('get_findings', { repo: 'acme/payments-api', pr: 482 });
    process.stderr.write(`[budget] get_findings concise x20: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.blocks).toBe(1);
    expect(r.structured?.['findings']).toHaveLength(20);
    expect(r.text.length).toBeLessThanOrEqual(6500);
  });

  it('detailed get_findings with limit 100 on 100 maxed findings stays within 21000 chars and pages', async () => {
    h.api.reviews = [maxedReview(100)];
    const r = await call('get_findings', {
      repo: 'acme/payments-api',
      pr: 482,
      limit: 100,
      response_format: 'detailed',
    });
    process.stderr.write(`[budget] get_findings detailed limit 100: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.text.length).toBeLessThanOrEqual(21_000);
    const s = r.structured as Record<string, any>;
    const shown = (s['findings'] as unknown[]).length;
    expect(shown).toBeLessThan(100);
    expect(s['has_more']).toBe(true);
    expect(s['next_offset']).toBe(shown);
    expect(s['truncated_by_budget']).toBe(true);
  });

  it('get_blast_radius on 60 symbols with long names and 20 callers each stays within 21000 chars and cuts', async () => {
    h.api.blastMap = blast({
      changed_symbols: [],
      downstream: Array.from({ length: 60 }, (_, i) => ({
        symbol: `S${i}`.padEnd(100, 's'),
        file: `src/${i}/`.padEnd(80, 'f'),
        callers: Array.from({ length: 20 }, (_, j) => ({ name: `caller${j}`.padEnd(60, 'c'), file: `src/c/${j}/`.padEnd(80, 'p'), line: j + 1 })),
        total_callers: 37,
        endpoints_affected: ['GET /a'.padEnd(100, 'e')],
        crons_affected: [],
      })),
    });
    const r = await call('get_blast_radius', { repo: 'acme/payments-api', pr: 482 });
    process.stderr.write(`[budget] get_blast_radius 60 symbols: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.blocks).toBe(1);
    expect(r.text.length).toBeLessThanOrEqual(21_000);
    expect(r.structured?.['has_more']).toBe(true);
    expect(r.structured?.['truncated_by_budget']).toBe(true);
  });

  it('get_pr_brief on a huge brief stays within 21000 chars, keeps every field and flags the cut', async () => {
    const long = (n: number, c: string) => c.repeat(n);
    const base = briefRecord();
    h.api.briefState = briefState({
      brief: briefRecord({
        stale: true,
        missing: Array.from({ length: 30 }, (_, i) => `note ${i} ${long(500, 'm')}`),
        brief: {
          summary: long(30_000, 's'),
          intent: { intent: long(5_000, 'i'), in_scope: Array.from({ length: 30 }, () => long(400, 'a')), out_of_scope: [long(400, 'o')] },
          blast: { summary: long(5_000, 'b'), degraded: true, reason: 'index_partial' },
          risks: {
            risks: Array.from({ length: 6 }, (_, i) => ({
              kind: 'security',
              title: `R${i} ${long(300, 't')}`,
              explanation: long(4_000, 'e'),
              severity: 'high' as const,
              file_refs: Array.from({ length: 10 }, (_, j) => `src/${j}/${long(150, 'p')}`),
            })),
          },
          review_focus: Array.from({ length: 8 }, (_, i) => ({ file: `src/${i}/${long(150, 'f')}`, line: i + 1, reason: long(3_000, 'r') })),
          history: { history: [] },
        },
      }),
      generating: true,
    });
    const r = await call('get_pr_brief', { repo: 'acme/payments-api', pr: 482 });
    process.stderr.write(`[budget] get_pr_brief huge: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.blocks).toBe(1);
    expect(r.text.length).toBeLessThanOrEqual(21_000);
    const s = r.structured as Record<string, any>;
    expect(s['truncated_by_budget']).toBe(true);
    expect(Object.keys(s['brief']).sort()).toEqual(
      ['blast', 'cost_usd', 'dropped', 'generated_at', 'head_sha', 'history', 'intent', 'missing', 'model', 'pr_id', 'review_focus', 'risks', 'stale', 'summary', 'tokens_in', 'tokens_out'].sort(),
    );
    expect(s['brief']['blast']).toEqual({ summary: expect.any(String), degraded: true, reason: 'index_partial' });
    expect(base.brief.risks.risks.length).toBe(2);
  });

  it('list_agents on 8 agents with long descriptions stays within 6500 chars and never leaks a prompt', async () => {
    h.api.agents = Array.from({ length: 8 }, (_, i) =>
      agent({ id: `a${i}`, name: `Agent ${String(i).padStart(2, '0')}`, description: 'd'.repeat(500), model: 'm'.repeat(40) }),
    );
    const r = await call('list_agents', {});
    process.stderr.write(`[budget] list_agents 8 agents with 200-char descriptions: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.text.length).toBeLessThanOrEqual(6500);
    expect(r.text).not.toContain('system_prompt');
  });

  it('get_conventions at the default limit (30 of 40 rules of 100 chars) stays within 6500 chars', async () => {
    h.api.conventionList = {
      last_scan_at: '2026-11-30T10:00:00.000Z',
      candidates: Array.from({ length: 40 }, (_, i) =>
        convention({ id: `c${i}`, rule: `R${i} `.padEnd(100, 'x'), evidence_path: `src/${i}/`.padEnd(50, 'p'), confidence: 0.9 }),
      ),
    };
    const r = await call('get_conventions', { repo: 'acme/payments-api' });
    process.stderr.write(`[budget] get_conventions default: ${r.text.length} chars\n`);
    expect(r.isError).toBe(false);
    expect(r.text.length).toBeLessThanOrEqual(6500);
  });
});
