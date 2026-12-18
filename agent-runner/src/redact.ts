/** Replacement written in place of every secret value. */
export const REDACTED = '***';

/**
 * Build a function that masks known secret values in any text.
 *
 * @param values - candidate secret values; undefined and empty entries are ignored.
 * @returns a function replacing every occurrence of each secret with `***`.
 */
export function createRedactor(values: (string | undefined)[]): (text: string) => string {
  const secrets = [...new Set(values.filter((v): v is string => typeof v === 'string' && v !== ''))].sort(
    (a, b) => b.length - a.length,
  );
  return (text: string): string => {
    let out = text;
    for (const secret of secrets) out = out.split(secret).join(REDACTED);
    return out;
  };
}

/**
 * Recursively apply a redactor to every string inside a JSON-like value
 * (object keys are left untouched).
 *
 * @param value - any JSON-like value.
 * @param redact - the redactor from `createRedactor`.
 * @returns a copy with every string value redacted.
 */
export function redactDeep<T>(value: T, redact: (text: string) => string): T {
  if (typeof value === 'string') return redact(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, redact)) as unknown as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactDeep(item, redact);
    }
    return out as T;
  }
  return value;
}
