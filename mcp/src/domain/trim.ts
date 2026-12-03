/**
 * Cuts text to at most `max` characters, ending with an ellipsis when something was cut.
 * Never leaves half a surrogate pair at the cut.
 * @param text Input text.
 * @param max Maximum length of the result (>= 1).
 * @returns the text, or its prefix plus `…`
 */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = Math.max(0, max - 1);
  const last = text.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
}

/**
 * Collapses all whitespace runs (including newlines) to single spaces and trims.
 * @param text Input text.
 * @returns the single-line text
 */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Joins names for a message, showing at most `max` of them.
 * @param names Names to join.
 * @param max Maximum number of names shown.
 * @returns `a, b, c` or `a, b, … (+N more)`
 */
export function joinNames(names: readonly string[], max: number): string {
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')}, … (+${names.length - max} more)`;
}
