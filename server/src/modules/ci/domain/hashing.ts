import { createHash } from 'node:crypto';
import type { RunnerFile } from './types.js';

/**
 * Content hashes of exported files (domain ring, pure).
 */

/**
 * Computes the SHA-256 of bytes.
 *
 * @param bytes The content.
 * @returns Lowercase hex digest.
 */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Computes the git blob SHA of bytes, the value `git hash-object` prints.
 *
 * @param bytes The content.
 * @returns Lowercase 40-character hex SHA-1 of `blob <length>\0<bytes>`.
 */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash('sha1')
    .update(Buffer.from(`blob ${bytes.byteLength}\0`, 'utf8'))
    .update(bytes)
    .digest('hex');
}

/**
 * Computes the runner digest (AC-154): the SHA-256 of one `sha256sum` style line per runner file,
 * sorted bytewise by relative path.
 *
 * @param files The runner files.
 * @returns Lowercase hex digest.
 */
export function runnerDigest(files: readonly RunnerFile[]): string {
  const sorted = [...files].sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
  const text = sorted.map((file) => `${sha256Hex(file.bytes)}  ${file.path}\n`).join('');
  return sha256Hex(Buffer.from(text, 'utf8'));
}
