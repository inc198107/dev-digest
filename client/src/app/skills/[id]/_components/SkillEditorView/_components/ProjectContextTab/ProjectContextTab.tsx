import type { SkillListItem } from "@devdigest/shared";
import { ContextAttachPanel } from "@/components/project-context";

/**
 * The "Project context to use" tab: the repo documents every agent using this skill inherits.
 * @param props.skill The skill being edited.
 * @returns The attach panel bound to the skill.
 */
export function ProjectContextTab({ skill }: { skill: SkillListItem }) {
  return <ContextAttachPanel owner={{ kind: "skill", id: skill.id }} />;
}
