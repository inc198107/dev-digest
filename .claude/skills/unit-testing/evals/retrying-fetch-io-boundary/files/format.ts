const DRAFT_PREFIX = /^(\[wip\]|wip:)\s*/i;

export function isDraftTitle(raw: string): boolean {
  return DRAFT_PREFIX.test(raw.trim());
}

export function normalizeTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(DRAFT_PREFIX, '');
}
