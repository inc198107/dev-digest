import { createHash } from 'node:crypto';
import type {
  EvalCasePrMeta,
  EvalCaseType,
  EvalConfigSnapshot,
  EvalExpectation,
} from '@devdigest/shared';

/**
 * Serialize a JSON value with object keys sorted at every level; `undefined` members are
 * omitted like `JSON.stringify` does.
 *
 * @param value - A JSON-compatible value.
 * @returns A canonical JSON string.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const members = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${members.join(',')}}`;
}

/**
 * SHA-256 of a string.
 *
 * @param text - Input text.
 * @returns Lowercase hex digest.
 */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Hash of a configuration snapshot (SPEC-05 AC-59).
 *
 * @param snapshot - The run's configuration snapshot.
 * @returns A stable hex hash; any field change changes it.
 */
export function configHash(snapshot: EvalConfigSnapshot): string {
  return sha256Hex(canonicalJson(snapshot));
}

/** The frozen content of a case that identifies it for fingerprints. */
export interface FingerprintInput {
  type: EvalCaseType;
  expectations: EvalExpectation[];
  input_diff: string;
  input_meta: EvalCasePrMeta;
}

/**
 * Fingerprint of one case's type, expectations and frozen input (name and notes excluded).
 *
 * @param c - The case content.
 * @returns A hex hash.
 */
export function inputFingerprint(c: FingerprintInput): string {
  return sha256Hex(
    canonicalJson({
      type: c.type,
      expectations: c.expectations,
      input_diff: c.input_diff,
      input_meta: c.input_meta,
    }),
  );
}

/**
 * Fingerprint of a run's dataset (SPEC-05 AC-60): case id, type, expectations and frozen
 * input of every case in run order. Names and notes do not take part.
 *
 * @param cases - Included cases in run order.
 * @returns A hex hash.
 */
export function datasetFingerprint(cases: (FingerprintInput & { case_id: string })[]): string {
  return sha256Hex(
    canonicalJson(
      cases.map((c) => ({
        case_id: c.case_id,
        type: c.type,
        expectations: c.expectations,
        input_diff: c.input_diff,
        input_meta: c.input_meta,
      })),
    ),
  );
}
