import { AgentEvalView } from "./_components/AgentEvalView";

/**
 * Route: /eval/agents/[id] (per-agent eval dashboard). Thin entry: awaits the Next 15 async
 * `params` and hands the id to the client view, which loads everything through hooks. The view
 * is keyed by the id, so switching agents in its selector starts the next agent with fresh state
 * (no opened run or dialog carried over).
 * @param props.params The dynamic route params (a promise in Next 15).
 * @returns The agent eval view.
 */
export default async function AgentEvalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgentEvalView key={id} agentId={id} />;
}
