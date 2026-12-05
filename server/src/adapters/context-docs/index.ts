/**
 * context-docs adapter: guarded reads of markdown documents inside a repository clone.
 *
 * The clone is untrusted input (a repo can commit symlinks, huge files or binary junk under a
 * `.md` name). Every read goes through one set of checks, in this order: path shape, lstat
 * (regular file only), realpath inside the clone, size cap, strict UTF-8 decoding. Listing never
 * follows symlinks. Used by the project-context module for the document list, the preview, the
 * save-time check and review runs.
 */
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { MAX_READ_FILE_BYTES } from '../git/simple-git.js';

/** Outcome of reading one document. Only `ok` carries text. */
export type ContextDocRead =
  | { kind: 'ok'; text: string; bytes: number }
  | { kind: 'missing' | 'too_large' | 'unreadable' | 'not_allowed' };

/** One markdown file found in a clone. */
export interface ContextDocListing {
  /** Path relative to the clone root, always `/`-separated. */
  path: string;
  bytes: number;
}

export interface ContextDocsReader {
  /**
   * @param root Absolute clone directory.
   * @returns True when the directory exists.
   */
  cloneExists(root: string): Promise<boolean>;
  /**
   * @param root Absolute clone directory.
   * @returns Every regular `.md` file (any case), without following symlinks or entering
   *   dot-folders and node_modules. Empty when the root is missing.
   */
  listMarkdown(root: string): Promise<ContextDocListing[]>;
  /**
   * @param root Absolute clone directory.
   * @param relPath Path relative to the clone root, `/`-separated.
   * @returns The guarded read result; never throws for file problems.
   */
  read(root: string, relPath: string): Promise<ContextDocRead>;
}

/**
 * @param code Value of an error's `code`.
 * @returns True for the "nothing there" codes.
 */
function isAbsentCode(code: unknown): boolean {
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/**
 * @param relPath Candidate relative path.
 * @returns True when the path is empty, absolute, uses a backslash, has a drive letter, a NUL, or
 *   an empty, `.` or `..` segment.
 */
function isUnsafeRelPath(relPath: string): boolean {
  if (relPath === '' || relPath.startsWith('/') || relPath.includes('\\') || relPath.includes('\0')) {
    return true;
  }
  if (relPath.length >= 2 && relPath[1] === ':') return true;
  return relPath.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

/**
 * Open flag that refuses a symlink as the final path component. `undefined` on Windows, where it
 * falls back to 0.
 */
const NO_FOLLOW: number = constants.O_NOFOLLOW ?? 0;

/**
 * Reads a file through a single handle so the type and size checks apply to the very file read.
 *
 * Platform guarantees:
 * - POSIX (O_NOFOLLOW available): the open fails with ELOOP when the final component was swapped
 *   for a symlink, the handle's `dev`/`ino` must match the earlier stat of the resolved path
 *   (a replaced file gives `not_allowed`), and the handle's own stat decides regular-file and size.
 * - Windows (no O_NOFOLLOW, ino not reliable): the earlier lstat and realpath checks are the guard;
 *   only the handle stat (regular file, size) and the capped read are guaranteed on the handle.
 *
 * @param realFile Resolved absolute path, already checked to be inside the clone.
 * @param expected Earlier stat of the path to compare `dev`/`ino` with, or null to skip the check.
 * @returns The bytes (at most the cap), `too_large` or `not_allowed`. Other failures throw.
 */
async function readThroughHandle(
  realFile: string,
  expected: { dev: number; ino: number } | null,
): Promise<Buffer | 'not_allowed' | 'too_large'> {
  let handle;
  try {
    handle = await open(realFile, constants.O_RDONLY | NO_FOLLOW);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ELOOP') return 'not_allowed';
    throw err;
  }
  try {
    const hst = await handle.stat();
    if (!hst.isFile()) return 'not_allowed';
    if (expected && (hst.dev !== expected.dev || hst.ino !== expected.ino)) return 'not_allowed';
    if (hst.size > MAX_READ_FILE_BYTES) return 'too_large';
    const buf = Buffer.alloc(MAX_READ_FILE_BYTES + 1);
    let total = 0;
    while (total < buf.length) {
      const { bytesRead } = await handle.read(buf, total, buf.length - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    if (total > MAX_READ_FILE_BYTES) return 'too_large';
    return buf.subarray(0, total);
  } finally {
    await handle.close();
  }
}

export class FsContextDocsReader implements ContextDocsReader {
  async cloneExists(root: string): Promise<boolean> {
    try {
      return (await lstat(root)).isDirectory();
    } catch {
      return false;
    }
  }

  async listMarkdown(root: string): Promise<ContextDocListing[]> {
    const out: ContextDocListing[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
          await walk(join(dir, entry.name), rel);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
          try {
            const st = await lstat(join(dir, entry.name));
            if (st.isFile()) out.push({ path: rel, bytes: st.size });
          } catch {
            continue;
          }
        }
      }
    };
    await walk(root, '');
    return out;
  }

  async read(root: string, relPath: string): Promise<ContextDocRead> {
    if (isUnsafeRelPath(relPath)) return { kind: 'not_allowed' };
    const abs = join(root, ...relPath.split('/'));
    try {
      const st = await lstat(abs);
      if (st.isSymbolicLink() || !st.isFile()) return { kind: 'not_allowed' };
      const [realRoot, realFile] = await Promise.all([realpath(root), realpath(abs)]);
      if (!realFile.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) {
        return { kind: 'not_allowed' };
      }
      if (st.size > MAX_READ_FILE_BYTES) return { kind: 'too_large' };
      const buf = await readThroughHandle(realFile, NO_FOLLOW ? st : null);
      if (buf === 'not_allowed' || buf === 'too_large') return { kind: buf };
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        return { kind: 'ok', text, bytes: buf.length };
      } catch {
        return { kind: 'unreadable' };
      }
    } catch (err) {
      if (isAbsentCode((err as NodeJS.ErrnoException).code)) return { kind: 'missing' };
      return { kind: 'unreadable' };
    }
  }
}
