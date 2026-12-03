/**
 * ViewToggle - two pressed-state buttons that switch the card between the tree and the graph.
 */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { s } from "../../styles";

export type BlastView = "tree" | "graph";

const VIEWS: readonly BlastView[] = ["tree", "graph"];

interface ViewToggleProps {
  value: BlastView;
  onChange: (view: BlastView) => void;
}

/**
 * Tree/graph switch.
 * @param props Current view and change callback.
 * @returns The toggle element.
 */
export function ViewToggle({ value, onChange }: ViewToggleProps) {
  const t = useTranslations("blast");
  return (
    <div style={s.viewToggle}>
      {VIEWS.map((view) => (
        <button
          key={view}
          type="button"
          style={value === view ? s.viewButtonActive : s.viewButton}
          aria-pressed={value === view}
          onClick={() => onChange(view)}
        >
          {t(`view.${view}`)}
        </button>
      ))}
    </div>
  );
}
