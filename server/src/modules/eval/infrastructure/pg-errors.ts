/**
 * Read a Postgres error field from the thrown error, falling back to its `cause` (newer
 * Drizzle versions wrap driver errors; 0.38 does not).
 *
 * @param err The caught value.
 * @param field The field name (`code`, `constraint_name`).
 * @returns The field value when it is a string.
 */
function pgField(err: unknown, field: string): string | undefined {
  for (const candidate of [err, (err as { cause?: unknown } | null)?.cause]) {
    const value = (candidate as Record<string, unknown> | null | undefined)?.[field];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/**
 * Whether an error is a Postgres unique violation, optionally of a named constraint.
 *
 * @param err The caught value.
 * @param constraint Constraint or index name to match; any unique violation when omitted.
 * @returns True for SQLSTATE 23505 (and the named constraint, when it is reported).
 */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  if (pgField(err, 'code') !== '23505') return false;
  if (constraint === undefined) return true;
  const name = pgField(err, 'constraint_name');
  return name === undefined || name === constraint;
}
