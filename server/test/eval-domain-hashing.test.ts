import { describe, expect, it } from 'vitest';
import type { EvalConfigSnapshot } from '@devdigest/shared';
import { buildConfigSnapshot } from '../src/modules/eval/domain/snapshot.js';
import {
  canonicalJson,
  configHash,
  datasetFingerprint,
  inputFingerprint,
} from '../src/modules/eval/domain/hashing.js';

const meta = { number: 1, repo_full_name: 'o/r', title: 'T', body: 'B', head_sha: 'abc' };
const ex = {
  file: 'a.ts',
  start_line: 1,
  end_line: 2,
  category: 'bug' as const,
  must_mention: ['x'],
};
const base: EvalConfigSnapshot = {
  agent_version: 3,
  provider: 'openrouter',
  model: 'm',
  strategy: 'auto',
  system_prompt: 'p',
  skills: [{ name: 's', version: 1, text: 't' }],
};

describe('eval domain: hashing and snapshot', () => {
  it('SPEC-05 AC-58 the snapshot has the agent fields and ordered skills with texts', () => {
    const skills = [
      { name: 's', version: 1, text: 't' },
      { name: 'u', version: 2, text: 'v' },
    ];
    const s = buildConfigSnapshot(
      { version: 3, provider: 'openrouter', model: 'm', strategy: 'auto', system_prompt: 'p' },
      skills,
    );
    /** the snapshot mirrors the agent and keeps skill order */
    expect(s).toEqual({ ...base, skills });
  });

  it('SPEC-05 AC-58 a missing strategy defaults to single-pass', () => {
    const nullStrategy = buildConfigSnapshot(
      { version: 1, provider: 'openai', model: 'm', strategy: null, system_prompt: '' },
      [],
    );
    /** null strategy gives single-pass */
    expect(nullStrategy.strategy).toBe('single-pass');
    const noStrategy = buildConfigSnapshot(
      { version: 1, provider: 'openai', model: 'm', system_prompt: '' },
      [],
    );
    /** undefined strategy gives single-pass */
    expect(noStrategy.strategy).toBe('single-pass');
  });

  it('SPEC-05 AC-59 the same snapshot gives the same hash regardless of key order', () => {
    const shuffled = {
      skills: base.skills,
      system_prompt: 'p',
      strategy: base.strategy,
      model: 'm',
      provider: base.provider,
      agent_version: 3,
    } as EvalConfigSnapshot;
    /** equal content hashes equally */
    expect(configHash(shuffled)).toBe(configHash(base));
    /** the hash is a sha-256 hex */
    expect(configHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['agent_version', { agent_version: 4 }],
    ['provider', { provider: 'openai' as const }],
    ['model', { model: 'm2' }],
    ['strategy', { strategy: 'single-pass' as const }],
    ['system_prompt', { system_prompt: 'p2' }],
    ['skill version', { skills: [{ name: 's', version: 2, text: 't' }] }],
    ['skill text', { skills: [{ name: 's', version: 1, text: 't2' }] }],
    ['skill name', { skills: [{ name: 's2', version: 1, text: 't' }] }],
    ['skills removed', { skills: [] }],
  ])('SPEC-05 AC-59 changing %s changes the hash', (_n, patch) => {
    /** every snapshot field takes part in the hash */
    expect(configHash({ ...base, ...patch })).not.toBe(configHash(base));
  });

  it('SPEC-05 AC-59 canonicalJson sorts keys and omits undefined', () => {
    /** nested keys are sorted and undefined members dropped */
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [2, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[2,{"y":2,"z":1}]},"b":1}',
    );
  });

  const c1 = {
    case_id: 'c1',
    type: 'must_find' as const,
    expectations: [ex],
    input_diff: 'D',
    input_meta: meta,
  };
  const c2 = { ...c1, case_id: 'c2' };

  it('SPEC-05 AC-60 names and notes do not change the fingerprint', () => {
    const named = { ...c1, name: 'other name', notes: 'n' };
    /** extra name and notes fields are ignored */
    expect(datasetFingerprint([named])).toBe(datasetFingerprint([c1]));
    /** the per-case fingerprint ignores them as well */
    expect(inputFingerprint(named)).toBe(inputFingerprint(c1));
  });

  it('SPEC-05 AC-60 id, type, expectations, diff and meta change the fingerprint', () => {
    const base0 = datasetFingerprint([c1]);
    /** id changes it */
    expect(datasetFingerprint([{ ...c1, case_id: 'zz' }])).not.toBe(base0);
    /** type changes it */
    expect(datasetFingerprint([{ ...c1, type: 'must_not_flag' }])).not.toBe(base0);
    /** expectations change it */
    expect(datasetFingerprint([{ ...c1, expectations: [{ ...ex, end_line: 9 }] }])).not.toBe(
      base0,
    );
    /** the frozen diff changes it */
    expect(datasetFingerprint([{ ...c1, input_diff: 'D2' }])).not.toBe(base0);
    /** the frozen PR meta changes it */
    expect(datasetFingerprint([{ ...c1, input_meta: { ...meta, title: 'T2' } }])).not.toBe(base0);
    /** run order matters */
    expect(datasetFingerprint([c1, c2])).not.toBe(datasetFingerprint([c2, c1]));
  });
});
