import type { ContextAttachment, InheritedContextAttachment } from "@devdigest/shared";
import {
  useAgentContext,
  useSaveAgentContext,
  useSaveSkillContext,
  useSkillContext,
} from "@/lib/hooks/project-context";

/** The agent or skill whose attachments a panel edits. */
export interface ContextOwner {
  kind: "agent" | "skill";
  id: string;
}

/**
 * Loads and saves the attachments of one owner for one repo, hiding which of the two route families serves it.
 * @param owner The agent or skill.
 * @param repoId Selected repository id.
 * @returns The own and inherited attachments, the token total, the "Serializes as" outline, the query state
 *   and `save` (full path list).
 */
export function useOwnerContext(owner: ContextOwner, repoId: string | null) {
  const agent = useAgentContext(owner.kind === "agent" ? owner.id : null, repoId);
  const skill = useSkillContext(owner.kind === "skill" ? owner.id : null, repoId);
  const saveAgent = useSaveAgentContext(owner.kind === "agent" ? owner.id : null, repoId);
  const saveSkill = useSaveSkillContext(owner.kind === "skill" ? owner.id : null, repoId);
  const query = owner.kind === "agent" ? agent : skill;
  const attached: ContextAttachment[] = query.data?.attached ?? [];
  const inherited: InheritedContextAttachment[] = agent.data?.inherited ?? [];
  const save = owner.kind === "agent" ? saveAgent.mutate : saveSkill.mutate;
  return {
    query,
    attached,
    inherited,
    totalTokens: query.data?.total_tokens ?? 0,
    outline: query.data?.outline ?? [],
    save,
  };
}
