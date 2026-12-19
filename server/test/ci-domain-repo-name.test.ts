import { describe, expect, it } from 'vitest';
import { hasDotSegment } from '../src/modules/ci/domain/repo-name.js';

describe('ci repo-name rule', () => {
  it('flags a . or .. segment in either position', () => {
    /** A dot-only segment is rejected whichever side of the slash it is on. */
    for (const repo of ['../..', '..' + '/api', 'acme/..', './api', 'acme/.']) expect(hasDotSegment(repo)).toBe(true);
  });

  it('accepts ordinary names, including dots inside a segment', () => {
    /** Dots that are part of a longer segment are legal GitHub names. */
    for (const repo of ['acme/api', 'acme/my.repo', '.github/x', 'a.b/c..d']) expect(hasDotSegment(repo)).toBe(false);
  });
});
