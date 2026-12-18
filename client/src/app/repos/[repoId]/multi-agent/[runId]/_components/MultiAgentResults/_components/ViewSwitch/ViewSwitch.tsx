"use client";

import { useRef, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { RESULTS_VIEWS, type ResultsView } from "../../helpers";
import { s } from "../../styles";

/**
 * Columns/Tabs switch: a radio group with a roving tabindex; the arrow keys move the selection
 * (SPEC-06 AC-139).
 * @param props.value - the selected layout
 * @param props.onChange - called with the newly selected layout
 */
export function ViewSwitch({ value, onChange }: { value: ResultsView; onChange: (view: ResultsView) => void }) {
  const t = useTranslations("runs");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = RESULTS_VIEWS.indexOf(value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const nextIndex = (index + step + RESULTS_VIEWS.length) % RESULTS_VIEWS.length;
    const next = RESULTS_VIEWS[nextIndex];
    if (!next) return;
    onChange(next);
    refs.current[nextIndex]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={t("results.view.label")} style={s.switchGroup} onKeyDown={onKeyDown}>
      {RESULTS_VIEWS.map((view, i) => (
        <button
          key={view}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={view === value}
          tabIndex={view === value ? 0 : -1}
          style={s.radio(view === value)}
          onClick={() => onChange(view)}
        >
          {t(`results.view.${view}`)}
        </button>
      ))}
    </div>
  );
}
