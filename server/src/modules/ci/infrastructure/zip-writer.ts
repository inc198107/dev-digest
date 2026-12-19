import { zipSync, type Zippable } from 'fflate';
import type { CiZipWriter } from '../application/ports.js';

/** Fixed entry time (local 1980-01-01 00:00, the DOS epoch) so equal input gives equal bytes. */
const FIXED_MTIME = new Date(1980, 0, 1, 0, 0, 0);

/** Writes a zip archive with fflate; entries keep the input order and a fixed mtime (AC-51). */
export class FflateZipWriter implements CiZipWriter {
  /**
   * @param files Entries in the wanted archive order.
   * @returns The archive bytes.
   */
  write(files: { path: string; bytes: Uint8Array }[]): Uint8Array {
    const data: Zippable = {};
    for (const file of files) {
      data[file.path] = [file.bytes, { mtime: FIXED_MTIME }];
    }
    return zipSync(data);
  }
}
