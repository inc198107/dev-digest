import { describe, expect, it } from 'vitest';
import * as messages from '../../src/domain/messages.js';
import { parseRepoRef, sameRepoName } from '../../src/domain/repo-ref.js';
import { atLeast, compareSeverity, severityRank } from '../../src/domain/severity.js';
import { joinNames, oneLine, truncate } from '../../src/domain/trim.js';

describe('trim', () => {
  it('keeps short text and cuts long text with an ellipsis within the limit', () => {
    expect(truncate('abc', 5)).toBe('abc');
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('x'.repeat(500), 120)).toHaveLength(120);
  });

  it('does not split a surrogate pair', () => {
    const cut = truncate('ab😀cd', 4);
    expect(cut).toBe('ab…');
  });

  it('collapses whitespace and limits joined names', () => {
    expect(oneLine('a \n\n b\t c ')).toBe('a b c');
    expect(joinNames(['a', 'b', 'c'], 5)).toBe('a, b, c');
    expect(joinNames(['a', 'b', 'c', 'd'], 2)).toBe('a, b, … (+2 more)');
  });
});

describe('severity', () => {
  it('orders CRITICAL > WARNING > SUGGESTION', () => {
    expect(severityRank('CRITICAL')).toBeLessThan(severityRank('WARNING'));
    expect(compareSeverity('SUGGESTION', 'CRITICAL')).toBeGreaterThan(0);
  });

  it('filters by minimum severity', () => {
    expect(atLeast('CRITICAL', 'WARNING')).toBe(true);
    expect(atLeast('WARNING', 'WARNING')).toBe(true);
    expect(atLeast('SUGGESTION', 'WARNING')).toBe(false);
    expect(atLeast('SUGGESTION', undefined)).toBe(true);
  });
});

describe('repo-ref', () => {
  it('parses owner/name and rejects malformed values', () => {
    expect(parseRepoRef(' acme/payments-api ')).toEqual({ owner: 'acme', name: 'payments-api', fullName: 'acme/payments-api' });
    for (const bad of ['acme', 'a/b/c', '/x', 'x/', 'a b/c', '']) expect(parseRepoRef(bad)).toBeNull();
    expect(parseRepoRef(`${'a'.repeat(150)}/${'b'.repeat(60)}`)).toBeNull();
  });

  it('compares names case-insensitively', () => {
    expect(sameRepoName('ACME/Payments-API', 'acme/payments-api')).toBe(true);
    expect(sameRepoName('acme/a', 'acme/b')).toBe(false);
  });
});

describe('messages', () => {
  it('uses the D1 wording for an unreachable API', () => {
    expect(messages.apiUnreachable('http://localhost:3001').message).toBe(
      'DevDigest API not reachable at http://localhost:3001; start it with ./scripts/dev.sh',
    );
  });

  it('uses the D4 wording for a repo that is not connected and lists alternatives', () => {
    const o = messages.repoNotConnected('acme/x', 'http://localhost:3000', ['acme/a', 'acme/b']);
    expect(o.code).toBe('repo_not_connected');
    expect(o.message).toBe('repo acme/x is not connected in DevDigest; add it in the UI at http://localhost:3000');
    expect(o.next).toContain('acme/a, acme/b');
  });

  it('uses the D4 wording for an unknown agent and caps the list at 20 names', () => {
    const names = Array.from({ length: 25 }, (_, i) => `a${i}`);
    const o = messages.agentNotFound('zzz', names);
    expect(o.message.startsWith("Agent 'zzz' not found. Call list_agents (available: a0, a1")).toBe(true);
    expect(o.message).toContain('(+5 more)');
  });

  it('truncates the echoed API message to 200 characters and flattens it', () => {
    const o = messages.apiError(500, `line1\n${'x'.repeat(500)}`);
    expect(o.message).not.toContain('\n');
    expect(o.message.length).toBeLessThan(260);
  });

  it('gives every error a non-empty next step', () => {
    const all = [
      messages.apiUnreachable('u'),
      messages.repoNotConnected('a/b', 'w'),
      messages.prNotFound('a/b', 1, 'w'),
      messages.agentNotFound('x', []),
      messages.agentDisabled('x', 'w'),
      messages.rateLimited(),
      messages.runFailed('r', null),
      messages.runCancelled('r'),
      messages.runNotFound('r'),
      messages.noReview('a/b', 1, 'x', ['y']),
      messages.invalidArguments('p', 'e'),
      messages.apiError(404),
      messages.requestTimeout('u'),
      messages.requestCancelled(),
      messages.badResponse('GET /x'),
    ];
    for (const o of all) expect(o.next.length).toBeGreaterThan(10);
  });

  it('reports a running review as ok with a next step', () => {
    const o = messages.runStillRunning('run-9');
    expect(o.kind).toBe('ok');
    expect(o.data).toEqual({ status: 'running', run_id: 'run-9', next: 'call get_findings with run_id' });
  });

  it('words the rate limit generally for a custom note', () => {
    expect(messages.rateLimited().next).toContain('review starts');
    const o = messages.rateLimited('blast radius reads are limited to 60 per minute');
    expect(o.code).toBe('rate_limited');
    expect(o.next).toContain('60 per minute');
    expect(o.next).not.toContain('review starts');
  });
});
