import { agentColor } from "../../_lib/agent-palette";
import { s } from "./styles";

/**
 * Colour marker plus the agent name as text, never the colour alone (SPEC-06 AC-146, AC-141).
 * @param props.name - agent name, already translated when it is the "Deleted agent" fallback
 * @param props.index - zero-based column position that selects the palette colour
 */
export function AgentMarker({ name, index }: { name: string; index: number }) {
  return (
    <span style={s.root}>
      <span aria-hidden="true" data-testid="agent-marker-dot" style={{ ...s.dot, background: agentColor(index) }} />
      <span style={s.name}>{name}</span>
    </span>
  );
}
