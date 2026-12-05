/**
 * ContextTab — the agent's "Context" tab: mounts the shared project-context attach panel for
 * this agent (the panel owns the repo selector, rows, inherited group and preview).
 */
"use client";

import React from "react";
import type { Agent } from "@devdigest/shared";
import { ContextAttachPanel } from "@/components/project-context";

export function ContextTab({ agent }: { agent: Agent }) {
  return <ContextAttachPanel owner={{ kind: "agent", id: agent.id }} />;
}
