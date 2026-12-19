import { describe, it, expect } from 'vitest';
import { FflateZipWriter } from '../src/modules/ci/infrastructure/zip-writer.js';
import { FflateZipReader } from '../src/adapters/archive/zip.js';

const enc = (s: string) => new TextEncoder().encode(s);

/** CI zip writer: round trip through the reader, entry order and reproducible bytes (AC-51). */
describe('FflateZipWriter', () => {
  const files = [
    { path: 'z-last.txt', bytes: enc('zzz') },
    { path: '.github/workflows/devdigest-review.yml', bytes: enc('name: x\n') },
    { path: 'a/first.bin', bytes: new Uint8Array([0, 1, 2, 255]) },
  ];

  it('round-trips entries with their bytes and keeps the input order', () => {
    const bytes = new FflateZipWriter().write(files);
    const reader = new FflateZipReader();
    const listed = reader.list(bytes, 100);
    /** Contract: the archive lists the entries in the order given, none added or dropped. */
    expect(listed.map((e) => e.name)).toEqual(files.map((f) => f.path));
    for (const f of files) {
      /** Contract: every entry unpacks to exactly the bytes written. */
      expect(Array.from(reader.read(bytes, f.path, 1000))).toEqual(Array.from(f.bytes));
    }
  });

  it('produces identical bytes for identical input', () => {
    const writer = new FflateZipWriter();
    /** Contract: a fixed entry time makes the archive reproducible. */
    expect(Array.from(writer.write(files))).toEqual(Array.from(writer.write(files)));
  });
});
