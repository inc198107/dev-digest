/** How many recent runs the overview lists across all agents (SPEC-05 AC-128). */
export const RECENT_RUNS_LIMIT = 6;

/** Route of an agent's eval dashboard page; the agent id is appended. */
export const AGENT_EVAL_HREF = "/eval/agents/";

/** Route of the Agents list. */
export const AGENTS_HREF = "/agents";

/** Sparkline size of an agent row. */
export const SPARKLINE_SIZE = { w: 96, h: 28 } as const;

/** Grid columns of an agent row: agent, headline, sparkline, recall, precision, citation. */
export const AGENT_ROW_COLS = "minmax(0, 1.4fr) minmax(0, 1.6fr) 100px 72px 72px 72px";
