/** Token total above which a tab warns that the attached context is large. */
export const CONTEXT_TOKEN_SOFT_CAP = 4000;

/** Badge colors of the built-in document types; any other configured folder gets the neutral badge. */
export const DOC_TYPE_COLORS: Record<string, { color: string; bg: string }> = {
  specs: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  docs: { color: "var(--ok)", bg: "var(--ok-bg)" },
  insights: { color: "var(--warn)", bg: "var(--warn-bg)" },
};
