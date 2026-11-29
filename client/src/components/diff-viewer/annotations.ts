import type { ReactNode } from "react";

/** One annotation attached to a diff line; the viewer knows nothing about what it represents. */
export interface DiffAnnotation {
  /** Line key in `keysForLine` format, e.g. "RIGHT:42". */
  key: string;
  /** Stable id of the annotation. */
  id: string;
  /** CSS colour of the left bar, e.g. "var(--crit)". */
  color: string;
  /** Short caption at the right of the line (already localized). */
  label: string;
  /** Card rendered under the line (or in the unmatched block). */
  render: () => ReactNode;
}

/** Annotation source injected by the route. */
export interface DiffAnnotationsApi {
  /** Annotations of one file, by its path. */
  forFile: (path: string) => DiffAnnotation[];
  /** False hides bar, caption, card and the unmatched block; the file dot stays. */
  visible: boolean;
  /** Optional localized heading of the block with annotations that match no rendered line. */
  unmatchedLabel?: string;
}
