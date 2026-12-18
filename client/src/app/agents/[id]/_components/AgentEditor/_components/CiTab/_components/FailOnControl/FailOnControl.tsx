"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiFailOn } from "@devdigest/shared";
import { FAIL_ON_HELP_ID, FAIL_ON_LABEL_ID, FAIL_ON_VALUES } from "../../constants";
import { arrowTarget } from "../../helpers";
import { s } from "../../styles";

/** Props of {@link FailOnControl}. */
export interface FailOnControlProps {
  value: CiFailOn;
  onChange: (value: CiFailOn) => void;
}

/**
 * "Fail CI on" segmented control built as a radiogroup: arrows move and select, Space/Enter select
 * the focused option, and only the selected option is in the tab order (AC-125, AC-126).
 * @param props The selected value and the change callback.
 * @returns The labelled control with its help text.
 */
export function FailOnControl({ value, onChange }: FailOnControlProps) {
  const t = useTranslations("ci");
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

  /**
   * Moves the selection with the arrow keys and focuses the new option.
   * @param e The key event.
   * @param index Index of the option that has focus.
   */
  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const target = arrowTarget(e.key, index, FAIL_ON_VALUES.length);
    if (target === null) return;
    e.preventDefault();
    const next = FAIL_ON_VALUES[target];
    if (next === undefined) return;
    onChange(next);
    refs.current[target]?.focus();
  };

  return (
    <div style={s.failOn}>
      <span id={FAIL_ON_LABEL_ID} style={s.failOnLabel}>
        {t("tab.failOn")}
      </span>
      <div role="radiogroup" aria-labelledby={FAIL_ON_LABEL_ID} aria-describedby={FAIL_ON_HELP_ID} style={s.segmented}>
        {FAIL_ON_VALUES.map((option, index) => {
          const selected = option === value;
          return (
            <button
              key={option}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              style={{ ...s.segment, ...(selected ? s.segmentOn : null) }}
              onClick={() => onChange(option)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              {t(`failOn.${option}`)}
            </button>
          );
        })}
      </div>
      <span id={FAIL_ON_HELP_ID} style={s.note}>
        {t("tab.failOnHelp")}
      </span>
    </div>
  );
}
