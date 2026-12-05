import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsContextDocsReader } from '../src/adapters/context-docs/index.js';
import { MAX_READ_FILE_BYTES } from '../src/adapters/git/simple-git.js';

/**
 * FsContextDocsReader treats the clone as untrusted: listing skips links and hidden folders,
 * reads refuse anything outside the clone, oversized files and invalid UTF-8.
 */

describe('FsContextDocsReader', () => {
  let base: string;
  let root: string;
  let fileLinkOk = false;
  const reader = new FsContextDocsReader();

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'ctx-docs-'));
    root = join(base, 'clone');
    await mkdir(join(root, 'docs', 'deep'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true });
    await mkdir(join(root, '.git'), { recursive: true });
    await mkdir(join(root, '.github'), { recursive: true });
    await mkdir(join(base, 'outside'), { recursive: true });
    await writeFile(join(root, 'README.md'), '# root\n');
    await writeFile(join(root, 'docs', 'a.md'), 'alpha');
    await writeFile(join(root, 'docs', 'UP.MD'), 'upper');
    await writeFile(join(root, 'docs', 'deep', 'b.md'), 'beta');
    await writeFile(join(root, 'docs', 'note.txt'), 'not markdown');
    await writeFile(join(root, 'node_modules', 'pkg', 'x.md'), 'x');
    await writeFile(join(root, '.git', 'y.md'), 'y');
    await writeFile(join(root, '.github', 'z.md'), 'z');
    await writeFile(join(root, 'big.md'), 'x'.repeat(MAX_READ_FILE_BYTES + 1));
    await writeFile(join(root, 'bad.md'), Buffer.from([0x68, 0xff, 0xfe, 0x69]));
    await writeFile(join(base, 'outside', 'secret.md'), 'secret');
    /** A junction needs no privileges on Windows. */
    await symlink(join(base, 'outside'), join(root, 'linked'), 'junction');
    try {
      await symlink(join(base, 'outside', 'secret.md'), join(root, 'link.md'), 'file');
      fileLinkOk = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EPERM') throw err;
    }
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('reports clone existence', async () => {
    expect(await reader.cloneExists(root)).toBe(true);
    expect(await reader.cloneExists(join(base, 'nope'))).toBe(false);
  });

  it('lists nested markdown with / separators, any case, skipping hidden, node_modules and links', async () => {
    const list = await reader.listMarkdown(root);
    const paths = list.map((d) => d.path).sort();
    expect(paths).toEqual(['README.md', 'bad.md', 'big.md', 'docs/UP.MD', 'docs/a.md', 'docs/deep/b.md']);
    expect(list.find((d) => d.path === 'big.md')?.bytes).toBe(MAX_READ_FILE_BYTES + 1);
  });

  it('returns an empty list for a missing root', async () => {
    expect(await reader.listMarkdown(join(base, 'nope'))).toEqual([]);
  });

  it('reads a nested file', async () => {
    expect(await reader.read(root, 'docs/deep/b.md')).toEqual({ kind: 'ok', text: 'beta', bytes: 4 });
    expect(await reader.read(root, 'docs/UP.MD')).toMatchObject({ kind: 'ok', text: 'upper' });
  });

  it('refuses a file behind a junction folder', async () => {
    expect(await reader.read(root, 'linked/secret.md')).toEqual({ kind: 'not_allowed' });
  });

  it('refuses a file symlink', async (ctx) => {
    if (!fileLinkOk) ctx.skip();
    expect(await reader.read(root, 'link.md')).toEqual({ kind: 'not_allowed' });
  });

  it('refuses oversized files', async () => {
    expect(await reader.read(root, 'big.md')).toEqual({ kind: 'too_large' });
  });

  it('reads a file of exactly the cap and returns the exact bytes through the handle', async () => {
    await writeFile(join(root, 'cap.md'), 'y'.repeat(MAX_READ_FILE_BYTES));
    const res = await reader.read(root, 'cap.md');
    expect(res).toMatchObject({ kind: 'ok', bytes: MAX_READ_FILE_BYTES });
    expect(res.kind === 'ok' && res.text === 'y'.repeat(MAX_READ_FILE_BYTES)).toBe(true);
  });

  it('returns exact text and byte count for multibyte content', async () => {
    await writeFile(join(root, 'utf.md'), 'héllo ✓');
    expect(await reader.read(root, 'utf.md')).toEqual({
      kind: 'ok',
      text: 'héllo ✓',
      bytes: Buffer.byteLength('héllo ✓'),
    });
  });

  it('flags invalid UTF-8 as unreadable', async () => {
    expect(await reader.read(root, 'bad.md')).toEqual({ kind: 'unreadable' });
  });

  it('refuses unsafe path shapes', async () => {
    for (const p of ['', '../outside/secret.md', 'docs/../README.md', './README.md', '/etc/passwd', 'docs\\a.md', 'C:/x.md', 'C:x.md']) {
      expect(await reader.read(root, p)).toEqual({ kind: 'not_allowed' });
    }
  });

  it('refuses a folder and reports a missing file', async () => {
    expect(await reader.read(root, 'docs')).toEqual({ kind: 'not_allowed' });
    expect(await reader.read(root, 'docs/none.md')).toEqual({ kind: 'missing' });
    expect(await reader.read(root, 'README.md/child.md')).toEqual({ kind: 'missing' });
  });
});
