import type { AnyToolDefinition } from '../application/tool.js';
import { getBlastRadiusTool } from './get-blast-radius.js';
import { getConventionsTool } from './get-conventions.js';
import { getFindingsTool } from './get-findings.js';
import { getPrBriefTool } from './get-pr-brief.js';
import { listAgentsTool } from './list-agents.js';
import { runAgentOnPr } from './run-agent-on-pr.js';

/** The registry: exactly the six tools of the server (R8, SPEC-02 AC-101), in the order the flow uses them. */
export const ALL_TOOLS: readonly AnyToolDefinition[] = [
  listAgentsTool,
  runAgentOnPr,
  getFindingsTool,
  getConventionsTool,
  getBlastRadiusTool,
  getPrBriefTool,
];
