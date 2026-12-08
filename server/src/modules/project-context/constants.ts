/** Most documents one repo list returns; the rest is reported through `truncated`. */
export const MAX_LISTED_DOCUMENTS = 500;

/** Largest document, in bytes, that is counted, previewed, attached or injected (1 MiB). */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** How many documents the list reads from disk at once. */
export const READ_CONCURRENCY = 16;

/**
 * Fixed prompt group headings (SPEC-03), keyed by the lower-cased document type. Any other type
 * gets `GROUP_HEADING_PREFIX` plus its configured name.
 */
export const GROUP_HEADINGS: Readonly<Record<string, string>> = {
  specs: 'Project specifications',
  docs: 'Project docs',
  insights: 'Project insights',
};

/** Prefix of the heading of a document type without a fixed heading. */
export const GROUP_HEADING_PREFIX = 'Project ';
