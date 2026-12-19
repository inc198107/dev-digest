/**
 * File-name slugs of exported agents and skills (domain ring, pure).
 */

/**
 * Builds a slug from a display name (AC-18): lowercase, every run of characters other than
 * `a-z` and `0-9` becomes one `-`, leading and trailing `-` are dropped.
 *
 * @param name The display name.
 * @param fallback The slug used when nothing is left.
 * @returns The slug.
 */
export function slugify(name: string, fallback: 'agent' | 'skill'): string {
  let out = '';
  let pendingDash = false;
  for (const ch of name.toLowerCase()) {
    const isWord = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
    if (isWord) {
      if (pendingDash && out !== '') out += '-';
      out += ch;
      pendingDash = false;
    } else {
      pendingDash = true;
    }
  }
  return out === '' ? fallback : out;
}

/**
 * Builds the slugs of the skills of one agent, in link order (AC-18). The second and later skills
 * with the same slug get `-2`, `-3`, and so on; a suffixed slug never collides with another slug.
 *
 * @param names Skill names in link order.
 * @returns One unique slug per name, in the same order.
 */
export function uniqueSkillSlugs(names: readonly string[]): string[] {
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  const result: string[] = [];
  for (const name of names) {
    const base = slugify(name, 'skill');
    let slug = base;
    if (used.has(slug)) {
      let n = nextSuffix.get(base) ?? 2;
      slug = `${base}-${n}`;
      while (used.has(slug)) {
        n += 1;
        slug = `${base}-${n}`;
      }
      nextSuffix.set(base, n + 1);
    }
    used.add(slug);
    result.push(slug);
  }
  return result;
}
