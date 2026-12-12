import type { EvalConfigSnapshot } from '@devdigest/shared';
import type { AgentForSnapshot, SkillForSnapshot } from './types.js';

/**
 * Freeze the agent configuration at run start (SPEC-05 AC-58, plan D26).
 *
 * @param agent - The agent's version, provider, model, strategy and system prompt.
 * @param skills - Linked enabled skills in link order.
 * @returns The snapshot; strategy defaults to `single-pass`.
 */
export function buildConfigSnapshot(
  agent: AgentForSnapshot,
  skills: SkillForSnapshot[],
): EvalConfigSnapshot {
  return {
    agent_version: agent.version,
    provider: agent.provider,
    model: agent.model,
    strategy: agent.strategy ?? 'single-pass',
    system_prompt: agent.system_prompt,
    skills: skills.map((s) => ({ name: s.name, version: s.version, text: s.text })),
  };
}
