import { describe, it, expect, vi } from 'vitest';
import { CachingTokenizer, TiktokenTokenizer, type Tokenizer } from '../src/adapters/tokenizer/index.js';

describe('CachingTokenizer', () => {
  it('counts like the inner tokenizer', () => {
    const inner = new TiktokenTokenizer();
    const cached = new CachingTokenizer(inner);
    const text = '# Title\n\nSome project rules, with words.';
    expect(cached.count(text)).toBe(inner.count(text));
  });

  it('calls inner once for identical text', () => {
    const count = vi.fn((t: string) => t.length);
    const cached = new CachingTokenizer({ count });
    expect(cached.count('hello')).toBe(5);
    expect(cached.count('hello')).toBe(5);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('evicts the least recently used entry', () => {
    const count = vi.fn((t: string) => t.length);
    const inner: Tokenizer = { count };
    const cached = new CachingTokenizer(inner, 2);
    cached.count('a');
    cached.count('bb');
    cached.count('a');
    cached.count('ccc');
    expect(count).toHaveBeenCalledTimes(3);
    cached.count('a');
    expect(count).toHaveBeenCalledTimes(3);
    cached.count('bb');
    expect(count).toHaveBeenCalledTimes(4);
  });
});
