/**
 * Local protection of untrusted blocks (domain ring, D26). `wrapUntrusted` only escapes the exact
 * lowercase `</untrusted>`; these helpers close the remaining gaps without changing it.
 */

const UNTRUSTED_TAG = /<[\s/]*untrusted/gi;

const CONTROL_CHARS = /[\x00-\x1f\x7f\u2028\u2029]/g;

/**
 * Break every `<untrusted`, `</untrusted`, `< /UNTRUSTED` (any case, any whitespace) so the text
 * cannot open or close a block. The first `<` of each match becomes `&lt;`. The regex is linear:
 * one character class, no nested quantifiers.
 * @param text Untrusted text.
 * @returns The text with no tag-like `untrusted` sequence left.
 */
export function neutralizeUntrustedTags(text: string): string {
  return text.replace(UNTRUSTED_TAG, (m) => `&lt;${m.slice(1)}`);
}

/**
 * Block label for a spec document: its path with control characters (including line and
 * paragraph separators) replaced by `?`. Other characters are escaped by `wrapUntrusted`.
 * @param path Repo-relative document path (untrusted).
 * @returns The label text.
 */
export function specLabel(path: string): string {
  return path.replace(CONTROL_CHARS, '?');
}
