"use client";

import React from "react";
import { Checkbox } from "@devdigest/ui";
import { s } from "../../styles";

/**
 * One agent of the picker: a checkbox named after the agent plus its estimate (AC-55, AC-60, AC-144).
 * @param props.name - agent name, used as the checkbox label and accessible name
 * @param props.checked - whether the agent is selected
 * @param props.estimate - already formatted estimate text ("~6.2s" or "no estimate yet")
 * @param props.onChange - called with the next checked state
 */
export function AgentRow({
  name,
  checked,
  estimate,
  onChange,
}: {
  name: string;
  checked: boolean;
  estimate: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <li style={s.row}>
      <Checkbox checked={checked} onChange={onChange} label={name} ariaLabel={name} />
      <span style={s.estimate}>{estimate}</span>
    </li>
  );
}
