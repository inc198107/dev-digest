"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "../DiffTab/styles";

interface RoleGroupHeaderProps {
  label: string;
  filesCount: number;
  /** Files of the group with findings; null hides the counter (no review yet). */
  findingFiles: number | null;
  open: boolean;
  onToggle: () => void;
}

/** Sticky header of one role group: label, file count, files-with-findings counter. */
export function RoleGroupHeader({ label, filesCount, findingFiles, open, onToggle }: RoleGroupHeaderProps) {
  const t = useTranslations("prReview.smartDiff");
  return (
    <button type="button" style={s.header} aria-expanded={open} onClick={onToggle}>
      {open ? <Icon.ChevronDown size={14} /> : <Icon.ChevronRight size={14} />}
      <span>{label}</span>
      <span style={s.count}>{t("filesCount", { count: filesCount })}</span>
      {findingFiles !== null && findingFiles > 0 && (
        <span style={s.findingsCount} aria-label={t("filesWithFindings", { count: findingFiles })}>
          ● {findingFiles}
        </span>
      )}
    </button>
  );
}
