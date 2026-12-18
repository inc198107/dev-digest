import { Checkbox } from "@devdigest/ui";
import { AgentMarker } from "@/app/repos/[repoId]/multi-agent/_components/AgentMarker";
import { s } from "./styles";

/**
 * One enabled agent on the Configure run page: checkbox (named by the agent), colour marker with
 * the name, description and estimate (SPEC-06 AC-76, AC-144, AC-146).
 * @param props.name - agent name
 * @param props.description - agent description
 * @param props.index - zero-based position of the agent, selects its colour
 * @param props.checked - whether the agent is part of the run
 * @param props.estimate - already formatted estimate text or "no estimate yet"
 * @param props.onChange - called with the new checked state
 */
export function AgentCard({
  name,
  description,
  index,
  checked,
  estimate,
  onChange,
}: {
  name: string;
  description: string;
  index: number;
  checked: boolean;
  estimate: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div style={s.card(checked)}>
      <Checkbox checked={checked} onChange={onChange} ariaLabel={name} />
      <div style={s.body}>
        <AgentMarker name={name} index={index} />
        {description && <span style={s.desc}>{description}</span>}
      </div>
      <span style={s.estimate}>{estimate}</span>
    </div>
  );
}
