import { z } from 'zod';
import { attempt } from '../application/api-errors.js';
import type { AgentView } from '../application/ports.js';
import { defineTool } from '../application/tool.js';
import { ok } from '../domain/outcome.js';
import { oneLine, truncate } from '../domain/trim.js';

/** Longest agent description returned (R10). */
export const MAX_AGENT_DESCRIPTION_CHARS = 200;
/** Most agents returned (A21): there are only a handful, so there is no pagination. */
export const MAX_AGENTS = 50;

/**
 * Orders agents: enabled first, then by name (A21).
 * @param agents Agents from the API.
 * @returns a new sorted array
 */
function sortAgents(agents: readonly AgentView[]): AgentView[] {
  return [...agents].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * `list_agents`: the reviewer agents a user can pass to `run_agent_on_pr`. Only
 * name, description, model and enabled are exposed; `AgentView` has no prompt field (R10).
 */
export const listAgentsTool = defineTool({
  name: 'list_agents',
  description:
    'List DevDigest reviewer agents (name, model, enabled, short description). Call first to pick the agent name for run_agent_on_pr.',
  inputShape: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(_args, ctx) {
    const listed = await attempt(() => ctx.api.listAgents({ signal: ctx.signal }), {
      apiUrl: ctx.config.apiUrl,
      webUrl: ctx.config.webUrl,
    });
    if (!listed.ok) return listed.outcome;
    const sorted = sortAgents(listed.value);
    const agents = sorted.slice(0, MAX_AGENTS).map((a) => ({
      name: a.name,
      description: truncate(oneLine(a.description), MAX_AGENT_DESCRIPTION_CHARS),
      model: a.model,
      enabled: a.enabled,
    }));
    const enabledCount = sorted.filter((a) => a.enabled).length;
    const headline =
      enabledCount === 0
        ? 'No enabled DevDigest agents; enable one on the Agents page of the DevDigest UI.'
        : `${enabledCount} enabled DevDigest agent(s) of ${sorted.length}.`;
    return ok(headline, { agents, total: sorted.length }, 'call run_agent_on_pr with repo, pr and an enabled agent name');
  },
});
