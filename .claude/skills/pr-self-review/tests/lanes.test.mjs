import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLaneReport } from '../scripts/lib/lanes.mjs';

const FILES = ['server/a.ts', 'client/b.tsx'];

/**
 * @param {Record<string, unknown>} [patch] Fields to override.
 * @returns {Record<string, unknown>} A complete lane report.
 */
function report(patch = {}) {
  return {
    filesReviewed: 2,
    coverage: [
      { path: 'server/a.ts', note: 'route schemas checked' },
      { path: 'client/b.tsx', note: 'hook usage checked' },
    ],
    findings: [{ skill: 'zod', severity: 'minor', file: 'server/a.ts', line: 3, title: 'Unbounded string' }],
    ...patch,
  };
}

test('accepts a complete report and returns its findings unchanged', () => {
  const r = checkLaneReport(report(), FILES);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.findings, report().findings);
  assert.equal(checkLaneReport(report({ findings: [] }), FILES).ok, true);
});

test('rejects the old bare-array answer', () => {
  const r = checkLaneReport([], FILES);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.errors[0] ?? '', /bare array/);
});

test('rejects filesReviewed below the lane size and a coverage gap', () => {
  const r = checkLaneReport(report({ filesReviewed: 1, coverage: [{ path: 'server/a.ts', note: 'ok' }] }), FILES);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.errors.join('\n'), /"filesReviewed" is 1 but the lane has 2/);
    assert.match(r.errors.join('\n'), /no note for 1 file\(s\): client\/b\.tsx/);
  }
});

test('treats an empty note as not covered', () => {
  const r = checkLaneReport(report({ coverage: [{ path: 'server/a.ts', note: 'ok' }, { path: 'client/b.tsx', note: ' ' }] }), FILES);
  assert.equal(r.ok, false);
});

test('rejects missing findings and an invalid finding', () => {
  const noFindings = checkLaneReport(report({ findings: undefined }), FILES);
  assert.equal(noFindings.ok, false);
  const bad = checkLaneReport(report({ findings: [{ skill: 'zod', severity: 'blocker', file: 'x', title: 't' }] }), FILES);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.errors.join('\n'), /severity/);
});
