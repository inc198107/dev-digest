import { describe, it, expect } from 'vitest';
import { createRedactor, redactDeep } from './redact.js';

describe('createRedactor', () => {
  it('AC-73: replaces every occurrence of every secret and ignores empty or undefined values', () => {
    const redact = createRedactor(['secret-A', undefined, '', 'tok-B']);
    expect(redact('a secret-A b tok-B c secret-A')).toBe('a *** b *** c ***');
    expect(redact('nothing here')).toBe('nothing here');
  });

  it('AC-73: masks the longer secret first when one contains the other', () => {
    expect(createRedactor(['abc', 'abcdef'])('x abcdef y')).toBe('x *** y');
  });

  it('AC-73: redactDeep masks strings in nested objects and arrays and keeps other values', () => {
    const redact = createRedactor(['S3CRET']);
    expect(redactDeep({ a: 'x S3CRET', b: [1, null, { c: 'S3CRET' }], d: true }, redact)).toEqual({
      a: 'x ***',
      b: [1, null, { c: '***' }],
      d: true,
    });
  });
});
