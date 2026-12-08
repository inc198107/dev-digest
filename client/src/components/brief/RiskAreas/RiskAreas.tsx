/* RiskAreas — the risks of the brief, shown inside the Intent card (slot).
   Every model-written text is rendered as a plain text node. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { SEVERITY_COLORS } from "./constants";
import { parseRiskRef, riskIcon, sortRisks } from "./helpers";
import { s } from "./styles";

interface RiskAreasProps {
  /** Risks of the shown brief; null renders the skeleton (generation without a stored brief). */
  risks: readonly Risk[] | null;
  /** Opens a file of the diff; the Overview decides whether the path is in the loaded file set. */
  onOpen: (path: string, line?: number) => void;
  /** Starts with every risk expanded (used by the showcase). */
  initiallyExpanded?: boolean;
}

/**
 * @param props.risks - Risks in model order, or null while a first generation is running.
 * @param props.onOpen - Called with the file reference the user clicked.
 * @param props.initiallyExpanded - Expand all risks on first render.
 * @returns The Risk areas block.
 */
export function RiskAreas({ risks, onOpen, initiallyExpanded = false }: RiskAreasProps) {
  const t = useTranslations("brief");
  const baseId = React.useId();
  const sorted = React.useMemo(() => (risks ? sortRisks(risks) : null), [risks]);
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() =>
    initiallyExpanded && risks ? new Set(sortRisks(risks).map((r, i) => `${i}-${r.title}`)) : new Set(),
  );

  /**
   * @param key - Row key of the risk.
   */
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div style={s.wrap}>
      <SectionLabel icon="AlertTriangle">{t("riskAreas.title")}</SectionLabel>
      {sorted === null ? (
        <div style={s.stack} role="status" aria-label={t("riskAreas.loading")}>
          <Skeleton height={34} width="60%" />
          <Skeleton height={34} width="45%" />
        </div>
      ) : sorted.length === 0 ? (
        <p style={s.muted}>{t("noRisks")}</p>
      ) : (
        <ul style={s.list}>
          {sorted.map((risk, i) => {
            const Kind = riskIcon(risk.kind);
            const first = risk.file_refs[0];
            const key = `${i}-${risk.title}`;
            const open = expanded.has(key);
            const panelId = `${baseId}-${i}`;
            const toggleLabel = `${open ? t("riskAreas.collapse") : t("riskAreas.expand")}: ${risk.title}`;
            return (
              <li key={key} style={s.row}>
                <div style={s.rowTop}>
                  <button
                    type="button"
                    style={{ ...s.main, cursor: first ? "pointer" : "default" }}
                    disabled={!first}
                    onClick={() => {
                      if (!first) return;
                      const ref = parseRiskRef(first);
                      onOpen(ref.path, ref.line);
                    }}
                  >
                    <span style={s.mainTop}>
                      <span style={s.icon(SEVERITY_COLORS[risk.severity])} data-kind={risk.kind} aria-hidden="true">
                        <Kind size={13} />
                      </span>
                      <span>{risk.title}</span>
                    </span>
                    <span style={s.severity}>{t(`riskAreas.severity.${risk.severity}`)}</span>
                    {first && (
                      <span className="mono" style={s.ref}>
                        {first}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    style={s.toggle}
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={toggleLabel}
                    title={toggleLabel}
                    onClick={() => toggle(key)}
                  >
                    <span style={s.chevron(open)} aria-hidden="true">
                      <Icon.ChevronDown size={14} />
                    </span>
                  </button>
                </div>
                {open && (
                  <div id={panelId} style={s.details}>
                    <p style={s.explanation}>{risk.explanation}</p>
                    {risk.file_refs.length > 0 && (
                      <div style={s.refs}>
                        <span style={s.refsLabel}>{t("riskAreas.files", { count: risk.file_refs.length })}</span>
                        {risk.file_refs.map((ref, j) => (
                          <button
                            key={`${j}-${ref}`}
                            type="button"
                            className="mono"
                            style={s.refButton}
                            onClick={() => {
                              const parsed = parseRiskRef(ref);
                              onOpen(parsed.path, parsed.line);
                            }}
                          >
                            {ref}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
