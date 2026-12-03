/**
 * Marks text that originates from a repository (PR titles, findings, conventions, summaries)
 * as untrusted data. The format is byte-identical to reviewer-core `wrapUntrusted`
 * (`reviewer-core/src/prompt.ts`), re-implemented here because that package is not imported
 * (A19). `</untrusted>` inside the content is neutralised as `<\/untrusted>`, which also keeps
 * a serialised JSON document valid (`\/` is a legal JSON escape).
 * @param label Trusted source label, e.g. `devdigest`.
 * @param content Untrusted text.
 * @returns the wrapped text
 */
export function markUntrusted(label: string, content: string): string {
  const safe = content.replaceAll('</untrusted>', '<\\/untrusted>');
  return `<untrusted source="${label}">\n${safe}\n</untrusted>`;
}
