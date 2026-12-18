import { describe, it, expect } from 'vitest';
import { resolveProvenance } from './provenance.js';
import type { CiEnv } from './context.js';

const SHA = 'abcdef0123456789abcdef0123456789abcdef01';
const GOOD_ENV: CiEnv = { GITHUB_REPOSITORY_ID: '123', GITHUB_RUN_ID: '456', GITHUB_RUN_ATTEMPT: '1' };
const GOOD_EVENT = { pull_request: { head: { sha: SHA } } };

describe('resolveProvenance', () => {
  it('AC-69: reads the ids from the env and the head sha from the event payload', () => {
    expect(resolveProvenance(GOOD_ENV, GOOD_EVENT)).toEqual({
      repoId: 123,
      runId: 456,
      runAttempt: 1,
      headSha: SHA,
    });
  });

  for (const name of ['GITHUB_REPOSITORY_ID', 'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT']) {
    it(`AC-70: ${name} missing, zero, non-numeric or unsafe is rejected by name without echoing the value`, () => {
      const missing = { ...GOOD_ENV };
      delete missing[name];
      expect(() => resolveProvenance(missing, GOOD_EVENT)).toThrow(name);
      for (const bad of ['0', 'abc12', '-5', '1.5', '007', '99999999999999999999']) {
        let message = '';
        try {
          resolveProvenance({ ...GOOD_ENV, [name]: bad }, GOOD_EVENT);
        } catch (err) {
          message = (err as Error).message;
        }
        expect(message).toContain(name);
        expect(message).not.toContain(bad);
      }
    });
  }

  it('AC-70: a missing event, a missing sha or a sha that is not 40 hex is rejected', () => {
    expect(() => resolveProvenance(GOOD_ENV, null)).toThrow(/head\.sha/);
    expect(() => resolveProvenance(GOOD_ENV, { pull_request: {} })).toThrow(/head\.sha/);
    for (const sha of ['abc123', `${SHA}0`, 'z'.repeat(40)]) {
      expect(() => resolveProvenance(GOOD_ENV, { pull_request: { head: { sha } } })).toThrow(/40-character/);
    }
  });
});
