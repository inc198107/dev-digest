import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  SmartDiff,
  Conformance,
  Onboarding,
  EvalRun,
  MemoryItem,
  RunTrace,
  RunStats,
  RunSummary,
  PrMeta,
  ReviewRecord,
  Settings,
  Repo,
  PrDetail,
  PrBrief,
  PrBriefRecord,
  PrBriefState,
  ReviewFocusItem,
} from '@devdigest/shared';

/** Valid blast radius fixture matching the extended contract. */
const blast = {
  changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'rateLimit',
      file: 'a.ts',
      callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
      total_callers: 1,
      endpoints_affected: ['GET /x'],
      crons_affected: ['c'],
    },
  ],
  summary: 's',
  totals: { symbols: 1, callers: 1, endpoints: 1, crons: 1 },
  degraded: false,
  reason: null,
  indexed_sha: 'abc123',
  limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
};

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
/** Valid PrBrief fixture in the new shape (summary, snapshots, risks, review focus, history). */
const briefFixture = {
  summary: 'Adds rate limiting to public endpoints.',
  intent: { intent: 'x', in_scope: [], out_of_scope: [] },
  blast,
  risks: { risks: [] },
  review_focus: [{ file: 'a.ts', line: 3, reason: 'entry point' }],
  history: { history: [] },
};

describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() => BlastRadius.parse(blast)).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('BlastRadius extended fields', () => {
    const { totals: _totals, ...withoutTotals } = blast;
    expect(BlastRadius.safeParse(withoutTotals).success).toBe(false);
    expect(BlastRadius.safeParse({ ...blast, reason: 'bogus' }).success).toBe(false);
    expect(BlastRadius.safeParse({ ...blast, indexed_sha: null }).success).toBe(true);
    expect(BlastRadius.safeParse({ ...blast, degraded: true, reason: 'no_data' }).success).toBe(true);
    expect(BlastRadius.safeParse({ ...blast, reason: null }).success).toBe(true);
  });

  it('PrBrief composes the extended blast', () => {
    expect(() =>
      PrBrief.parse(briefFixture),
    ).not.toThrow();
  });

  it('PrBrief accepts null intent and blast snapshots', () => {
    expect(PrBrief.safeParse({ ...briefFixture, intent: null, blast: null }).success).toBe(true);
    const { summary: _summary, ...noSummary } = briefFixture;
    expect(PrBrief.safeParse(noSummary).success).toBe(false);
  });

  it('ReviewFocusItem rejects line 0', () => {
    expect(ReviewFocusItem.safeParse({ file: 'a.ts', line: 1, reason: 'r' }).success).toBe(true);
    expect(ReviewFocusItem.safeParse({ file: 'a.ts', line: 0, reason: 'r' }).success).toBe(false);
  });

  it('PrBriefRecord accepts cost_usd null', () => {
    const record = {
      pr_id: 'p1',
      head_sha: 'abc',
      stale: false,
      generated_at: '2026-12-05T00:00:00.000Z',
      model: 'm',
      tokens_in: 10,
      tokens_out: 5,
      cost_usd: null,
      missing: [],
      dropped: { risks: 0, review_focus: 0 },
      brief: briefFixture,
    };
    expect(PrBriefRecord.safeParse(record).success).toBe(true);
    expect(PrBriefRecord.safeParse({ ...record, cost_usd: 0.01 }).success).toBe(true);
    expect(PrBriefRecord.safeParse({ ...record, tokens_in: -1 }).success).toBe(false);
  });

  it('PrBriefState accepts brief null', () => {
    expect(PrBriefState.safeParse({ brief: null, generating: false }).success).toBe(true);
    expect(PrBriefState.safeParse({ brief: null }).success).toBe(false);
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('Conformance / Onboarding / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      Onboarding.parse({
        sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        reviewed_recall: null,
        reviewed_precision: null,
        cases_passed: 17,
        cases_failed: 2,
        cases_error: 1,
        invalid_citations: 0,
        near_misses: 1,
        unlabelled: 3,
        pairs_total: 20,
        pairs_reviewed: 0,
        duration_ms: 12000,
        cost_usd: 0.23,
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
  });
});

describe('run cost contracts', () => {
  const stats = { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' };

  it('RunStats keeps cost_usd and still parses legacy traces without it', () => {
    expect(RunStats.parse({ ...stats, cost_usd: 0.0013 }).cost_usd).toBe(0.0013);
    expect(RunStats.parse({ ...stats, cost_usd: null }).cost_usd).toBeNull();
    expect(RunStats.parse(stats).cost_usd).toBeUndefined();
  });

  it('RunSummary requires cost_usd (nullable)', () => {
    const run = {
      run_id: 'r1',
      agent_id: 'a1',
      agent_name: 'General Reviewer',
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      status: 'done',
      error: null,
      duration_ms: 8200,
      tokens_in: 9119,
      tokens_out: 1240,
      findings_count: 3,
      grounding: '3/3 passed',
      ran_at: '2026-06-13T20:52:51.000Z',
      score: 38,
      blockers: 2,
    };
    expect(RunSummary.parse({ ...run, cost_usd: 0.0013 }).cost_usd).toBe(0.0013);
    expect(RunSummary.parse({ ...run, cost_usd: null }).cost_usd).toBeNull();
    expect(() => RunSummary.parse(run)).toThrow();
  });

  it('PrMeta and ReviewRecord accept an optional cost_usd', () => {
    const pr = {
      number: 482,
      title: 't',
      author: 'a',
      branch: 'b',
      base: 'main',
      head_sha: 'sha',
      additions: 1,
      deletions: 0,
      files_count: 1,
      status: 'reviewed',
    };
    expect(PrMeta.parse({ ...pr, cost_usd: 0.014 }).cost_usd).toBe(0.014);
    expect(PrMeta.parse(pr).cost_usd).toBeUndefined();

    const review = {
      id: 'rv1',
      pr_id: 'p1',
      agent_id: null,
      run_id: 'r1',
      kind: 'review',
      verdict: null,
      summary: null,
      score: 61,
      model: null,
      created_at: '2026-06-13T20:52:51.000Z',
      findings: [],
    };
    expect(ReviewRecord.parse({ ...review, cost_usd: 0.0014 }).cost_usd).toBe(0.0014);
    expect(ReviewRecord.parse(review).cost_usd).toBeUndefined();
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});
