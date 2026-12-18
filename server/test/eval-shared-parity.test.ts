import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import * as serverShared from '@devdigest/shared';
import * as clientShared from '../../client/src/vendor/shared/index.js';

/**
 * Contracts compared besides the `Eval*` family: the finding record gained `eval_case_id` in
 * SPEC-05 ("Contracts": change both copies, `server/src/vendor/shared` is canonical).
 */
const EXTRA_SCHEMAS = ['FindingRecord'];

/** A module namespace read as a plain record. */
type Exports = Record<string, unknown>;

/**
 * Whether a value is a Zod schema, recognised by its `_def` object rather than `instanceof`, so
 * the check does not depend on which `zod` instance built the schema.
 * @param value Any exported value.
 * @returns True for a Zod schema.
 */
function isSchema(value: unknown): value is { _def: object } {
  return typeof value === 'object' && value !== null && '_def' in value;
}

/**
 * Names of the eval contract schemas a copy exports.
 * @param mod Module namespace of one copy of `@devdigest/shared`.
 * @returns Sorted export names that start with `Eval` and hold a Zod schema.
 */
function evalSchemaNames(mod: Exports): string[] {
  return Object.keys(mod)
    .filter((name) => name.startsWith('Eval') && isSchema(mod[name]))
    .sort();
}

/**
 * Plain-data fingerprint of a Zod schema, built by walking its `_def`: schema kinds, object
 * fields, enum values, string and number checks, optional, nullable and default values.
 * Thunks (`shape`, `defaultValue`) are called; other functions (transforms, refinements) are
 * compared by their source text.
 * @param value Schema, part of a definition or a primitive.
 * @param key Property name the value was read from.
 * @returns A JSON-like structure that is equal for structurally equal schemas.
 */
function fingerprint(value: unknown, key = ''): unknown {
  if (typeof value === 'function') {
    if (key === 'shape' || key === 'defaultValue') return fingerprint((value as () => unknown)(), key);
    return `fn:${String(value)}`;
  }
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof RegExp) return `re:${String(value)}`;
  if (Array.isArray(value)) return value.map((item) => fingerprint(item));
  if (isSchema(value)) return fingerprint(value._def, '_def');
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(record).sort()) out[name] = fingerprint(record[name], name);
  return out;
}

const server = serverShared as unknown as Exports;
const client = clientShared as unknown as Exports;
const serverNames = evalSchemaNames(server);

describe('SPEC-05 shared contracts: the server and client copies match', () => {
  it('SPEC-05 Contracts both copies export the same eval schemas', () => {
    /** the eval contract family is present, so the per-schema comparison is not vacuous */
    expect(serverNames.length).toBeGreaterThanOrEqual(30);
    /** a schema added to or removed from one copy only is a drift between the copies */
    expect(evalSchemaNames(client)).toEqual(serverNames);
  });

  it.each([...serverNames, ...EXTRA_SCHEMAS])('SPEC-05 Contracts %s has the same structure in both copies', (name) => {
    /** fields, kinds, enum values, checks, optionality and defaults are identical in the client copy */
    expect(fingerprint(client[name])).toEqual(fingerprint(server[name]));
  });

  it('SPEC-05 Contracts the client copy is loaded with the server zod, so no client install is needed', () => {
    /** vitest.config.ts resolves the client copy's `zod` from server/, where the server CI jobs install it */
    expect(clientShared.EvalCase).toBeInstanceOf(z.ZodType);
  });

  it('SPEC-05 Contracts the fingerprint tells an added field and a changed check apart', () => {
    const base = serverShared.EvalCase;
    /** one extra field gives a different structure */
    expect(fingerprint(base.extend({ extra: z.string() }))).not.toEqual(fingerprint(base));
    /** a different length limit on the same field gives a different structure */
    expect(fingerprint(z.object({ a: z.string().min(1) }))).not.toEqual(fingerprint(z.object({ a: z.string().min(2) })));
  });
});
