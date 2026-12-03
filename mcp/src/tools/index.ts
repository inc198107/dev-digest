import type { AnyToolDefinition } from '../application/tool.js';
import { getBlastRadiusTool } from './get-blast-radius.js';
import { getConventionsTool } from './get-conventions.js';
import { getFindingsTool } from './get-findings.js';
import { listAgentsTool } from './list-agents.js';
import { runAgentOnPr } from './run-agent-on-pr.js';

/** The registry: exactly the five tools of the server (R8), in the order the flow uses them. */
export const ALL_TOOLS: readonly AnyToolDefinition[] = [
  listAgentsTool,
  runAgentOnPr,
  getFindingsTool,
  getConventionsTool,
  getBlastRadiusTool,
];
