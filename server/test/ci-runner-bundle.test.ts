import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { FsRunnerBundleReader } from '../src/modules/ci/infrastructure/runner-bundle.js';

const dirs: string[] = [];

/** @returns A fresh temp directory removed after the test. */
async function tmp(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), 'ci-bundle-'));
  dirs.push(d);
  return d;
}

afterEach(async () => {
  while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true });
});

/** Runner bundle reader over a real temp directory (AC-23, AC-24). */
describe('FsRunnerBundleReader', () => {
  it('reports unavailable and empty when the directory does not exist', async () => {
    const base = await tmp();
    const bundle = await new FsRunnerBundleReader(path.join(base, 'missing')).read();
    /** Contract: a missing directory is "runner not built", not an error. */
    expect(bundle).toEqual({ available: false, files: [] });
  });

  it('is unavailable without package.json in the root', async () => {
    const dir = await tmp();
    await writeFile(path.join(dir, 'index.js'), 'x');
    const bundle = await new FsRunnerBundleReader(dir).read();
    /** Contract: index.js alone is not a usable bundle. */
    expect(bundle.available).toBe(false);
    /** index.js alone is still listed in the files */
    expect(bundle.files.map((f) => f.path)).toEqual(['index.js']);
  });

  it('is available with both root files, walks nested dirs and sorts bytewise', async () => {
    const dir = await tmp();
    await mkdir(path.join(dir, 'lib', 'deep'), { recursive: true });
    await writeFile(path.join(dir, 'package.json'), '{}');
    await writeFile(path.join(dir, 'index.js'), 'main');
    await writeFile(path.join(dir, 'lib', 'deep', 'x.js'), 'x');
    await writeFile(path.join(dir, 'B.txt'), 'b');
    const bundle = await new FsRunnerBundleReader(dir).read();
    /** Contract: relative `/` paths, uppercase before lowercase (byte order), nested files included. */
    expect(bundle.files.map((f) => f.path)).toEqual(['B.txt', 'index.js', 'lib/deep/x.js', 'package.json']);
    /** both root files make the bundle available */
    expect(bundle.available).toBe(true);
    /** file bytes are read verbatim */
    expect(new TextDecoder().decode(bundle.files.find((f) => f.path === 'index.js')!.bytes)).toBe('main');
  });

  it('skips symlinks', async (ctx) => {
    const dir = await tmp();
    const outside = await tmp();
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
    await writeFile(path.join(dir, 'index.js'), 'main');
    await writeFile(path.join(dir, 'package.json'), '{}');
    try {
      await symlink(path.join(outside, 'secret.txt'), path.join(dir, 'link.txt'), 'file');
      await symlink(outside, path.join(dir, 'linkdir'), 'junction');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EPERM') ctx.skip();
      throw err;
    }
    const bundle = await new FsRunnerBundleReader(dir).read();
    /** Contract: symlinks (file or directory) never enter the bundle. */
    expect(bundle.files.map((f) => f.path)).toEqual(['index.js', 'package.json']);
  });
});
