import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { CiRunnerBundleReader } from '../application/ports.js';
import type { RunnerBundle, RunnerFile } from '../domain/types.js';

/**
 * Reads the built agent-runner bundle from a directory (infrastructure ring). Only regular
 * files are taken: symlinks and other entries are skipped (lstat, no following), and every
 * resolved path must stay inside the bundle directory.
 */
export class FsRunnerBundleReader implements CiRunnerBundleReader {
  /**
   * @param dir Absolute path of the runner dist directory.
   */
  constructor(private readonly dir: string) {}

  /**
   * @returns The files sorted bytewise by relative path; `available` when `index.js` and
   *   `package.json` sit in the root. A missing directory gives `available: false`.
   */
  async read(): Promise<RunnerBundle> {
    let root: string;
    try {
      const info = await lstat(this.dir);
      if (!info.isDirectory()) return { available: false, files: [] };
      root = await realpath(this.dir);
    } catch (err) {
      if (isMissing(err)) return { available: false, files: [] };
      throw err;
    }
    const files: RunnerFile[] = [];
    await this.walk(root, root, '', files);
    files.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
    const names = new Set(files.map((f) => f.path));
    return { available: names.has('index.js') && names.has('package.json'), files };
  }

  /**
   * @param root Resolved bundle root.
   * @param current Directory being walked.
   * @param prefix Relative path of `current` with `/` separators, '' at the root.
   * @param out Collected files.
   */
  private async walk(root: string, current: string, prefix: string, out: RunnerFile[]): Promise<void> {
    const entries = await readdir(current);
    for (const name of entries) {
      const full = path.join(current, name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (info.isDirectory()) {
        await this.walk(root, full, rel, out);
      } else if (info.isFile()) {
        const inside = path.relative(root, await realpath(full));
        if (inside.startsWith('..') || path.isAbsolute(inside)) continue;
        out.push({ path: rel, bytes: new Uint8Array(await readFile(full)) });
      }
    }
  }
}

/**
 * @param err A caught error.
 * @returns True for ENOENT and ENOTDIR.
 */
function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
