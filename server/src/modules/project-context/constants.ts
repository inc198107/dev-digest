/** Most documents one repo list returns; the rest is reported through `truncated`. */
export const MAX_LISTED_DOCUMENTS = 500;

/** Largest document, in bytes, that is counted, previewed, attached or injected (1 MiB). */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** How many documents the list reads from disk at once. */
export const READ_CONCURRENCY = 16;
