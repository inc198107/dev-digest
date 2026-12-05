import { Badge } from "@devdigest/ui";
import { DOC_TYPE_COLORS } from "../constants";

/**
 * Badge naming a document's type (its configured folder) as text.
 * @param props.type The type, e.g. `specs`.
 * @returns The badge.
 */
export function DocTypeBadge({ type }: { type: string }) {
  const palette = DOC_TYPE_COLORS[type];
  return (
    <Badge mono color={palette?.color} bg={palette?.bg}>
      {type}
    </Badge>
  );
}
