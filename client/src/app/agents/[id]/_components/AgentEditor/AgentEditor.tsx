/**
 * AgentEditor — the agent editor tabs: Config (model + system prompt), Skills (linked
 * skills in prompt order), Context (attached project documents), Evals (eval cases and runs) and CI
 * (Export to CI deployment, "Fail CI on" and the agent's CI runs).
 * Stats comes in a
 * later milestone. Tab state lives in ?tab=. Config stays mounted (hidden) while any other
 * tab is shown, so an unsaved config draft survives a switch away and back.
 */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { SkillsTab } from "./_components/SkillsTab";
import { ContextTab } from "./_components/ContextTab";
import { EvalsTab } from "./_components/EvalsTab";
import { CiTab } from "./_components/CiTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function AgentEditor({ agent, tab, onTab }: { agent: Agent; tab: string; onTab: (t: string) => void }) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        <div hidden={tab !== "config"}>
          <ConfigTab agent={agent} />
        </div>
        {tab === "skills" && <SkillsTab agent={agent} />}
        {tab === "context" && <ContextTab agent={agent} />}
        {tab === "evals" && <EvalsTab agent={agent} />}
        {tab === "ci" && <CiTab key={agent.id} agent={agent} />}
      </div>
    </div>
  );
}
