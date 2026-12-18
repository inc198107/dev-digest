import { describe, it, expect } from 'vitest';
import { FindingRecord } from '@devdigest/shared';
import { attributionFor, reviewToDto, type RunAttribution } from '../src/modules/reviews/helpers.js';

/**
 * Hermetic coverage of finding attribution (SPEC-06 AC-43, AC-44, AC-45). `attributionFor` is
 * pure; `reviewToDto` only stamps what it is given.
 */

const NOW = new Date('2026-01-01T00:00:00.000Z');

const review = {
  id: 'rev-1',
  workspaceId: 'ws',
  prId: 'pr-1',
  agentId: 'agent-1',
  runId: 'run-1',
  kind: 'review',
  verdict: 'approve',
  summary: 's',
  score: 90,
  model: 'm',
  createdAt: NOW,
} as never;

const finding = {
  id: 'f-1',
  reviewId: 'rev-1',
  file: 'a.ts',
  startLine: 1,
  endLine: 2,
  severity: 'WARNING',
  category: 'bug',
  title: 't',
  rationale: 'r',
  suggestion: null,
  confidence: 0.9,
  kind: 'finding',
  trifectaComponents: null,
  acceptedAt: null,
  dismissedAt: null,
} as never;

const run = (over: Partial<RunAttribution> = {}): RunAttribution => ({
  agent_id: 'agent-1',
  agent_name: 'Security',
  run_id: 'run-1',
  multi_agent_run_id: 'multi-1',
  source: 'local',
  ...over,
});

describe('attributionFor', () => {
  it('SPEC-06 AC-43 a run outside any multi-agent run yields multi_agent_run_id null', () => {
    const a = attributionFor(review, run({ multi_agent_run_id: null }), 'Security');
    /** A single-agent run has no parent, so the field is null while the rest is filled. */
    expect(a).toEqual({
      agent_id: 'agent-1',
      agent_name: 'Security',
      run_id: 'run-1',
      multi_agent_run_id: null,
      source: 'local',
    });
  });

  it('SPEC-06 AC-44 a review without a run keeps the review agent and nulls the run fields', () => {
    const a = attributionFor(review, undefined, 'Security');
    /** No run row: run_id, source and multi_agent_run_id are null; agent comes from the review. */
    expect(a).toEqual({
      agent_id: 'agent-1',
      agent_name: 'Security',
      run_id: null,
      multi_agent_run_id: null,
      source: null,
    });
  });

  it('SPEC-06 AC-44 a deleted agent leaves agent_id and agent_name null', () => {
    const a = attributionFor({ agentId: null }, run({ agent_id: null, agent_name: null }), null);
    /** The run survives (agent_id set null by FK) but names no agent. */
    expect(a.agent_id).toBeNull();
    /** With no agent there is no name to display (AC-44). */
    expect(a.agent_name).toBeNull();
    /** The run link survives agent deletion, so the finding stays traceable to its run (AC-44). */
    expect(a.run_id).toBe('run-1');
    /** The parent multi-agent run is kept too (AC-44). */
    expect(a.multi_agent_run_id).toBe('multi-1');
  });

  it('SPEC-06 AC-44 prefers the run agent over the review agent', () => {
    const a = attributionFor(review, run({ agent_id: 'agent-2', agent_name: 'Perf' }), 'Security');
    /** D14(f): agent_id = run.agent_id ?? review.agent_id, named after that agent. */
    expect(a.agent_id).toBe('agent-2');
    /** The name displayed follows the chosen agent, not the review's agent name (AC-44). */
    expect(a.agent_name).toBe('Perf');
  });
});

describe('reviewToDto attribution', () => {
  it('SPEC-06 AC-43 every finding carries all five fields, null without attribution', () => {
    const dto = reviewToDto(review, [finding]);
    /** Without attribution the contract fields are present and null. */
    expect(dto.findings[0]).toMatchObject({
      agent_id: null,
      agent_name: null,
      run_id: null,
      multi_agent_run_id: null,
      source: null,
    });
  });

  it('SPEC-06 AC-42 stamps the given attribution on every finding', () => {
    const dto = reviewToDto(review, [finding, finding], 'Security', null, undefined, attributionFor(review, run(), 'Security'));
    /** Both findings of the review carry the same run attribution. */
    expect(dto.findings.map((f) => f.multi_agent_run_id)).toEqual(['multi-1', 'multi-1']);
  });
});

describe('FindingRecord compatibility', () => {
  it('SPEC-06 AC-45 a finding without the attribution fields still parses', () => {
    const legacy = {
      id: 'f-1',
      severity: 'WARNING',
      category: 'bug',
      title: 't',
      file: 'a.ts',
      start_line: 1,
      end_line: 2,
      rationale: 'r',
      suggestion: null,
      confidence: 0.9,
      kind: 'finding',
      review_id: 'rev-1',
      accepted_at: null,
      dismissed_at: null,
    };
    /** Findings cached before the change have no attribution keys. */
    expect(FindingRecord.safeParse(legacy).success).toBe(true);
  });
});
