"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { CiPreviewFile } from "@devdigest/shared";
import { lineDiff } from "@/lib/line-diff";
import type { WizardModel } from "../../useExportWizard";
import { DIFF_LABEL_KEY, DIFF_MARK, EDITOR_ERROR_ID, formatBytes } from "./helpers";
import { s } from "./styles";

/**
 * Step 2: the files that will be created, the editable workflow and its problems (AC-17 to AC-31).
 * File text is rendered as plain text only.
 * @param props.model The wizard model.
 * @returns The step body.
 */
export function PreviewStep({ model }: { model: WizardModel }) {
  const t = useTranslations("ci");
  const [showChanges, setShowChanges] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const data = model.preview.data;

  const files = data?.files ?? [];
  const workflowFile = files.find((f) => f.kind === "workflow");
  const selected = files.find((f) => f.path === picked) ?? workflowFile;
  const editorValue = model.workflowDraft ?? data?.generated_workflow ?? "";
  const diff = useMemo(
    () => (showChanges && model.isEdited && data ? lineDiff(data.generated_workflow, editorValue) : []),
    [showChanges, model.isEdited, data, editorValue],
  );

  if (!data) {
    if (model.preview.isError) {
      const message = model.preview.error instanceof Error ? model.preview.error.message : "";
      return (
        <p role="alert" style={s.problem}>
          {t("preview.error", { message })}
        </p>
      );
    }
    return <p role="status">{t("preview.generating")}</p>;
  }

  const violations = data.violations;
  const problemIds = [model.tooLong ? `${EDITOR_ERROR_ID}-long` : null, violations.length > 0 ? `${EDITOR_ERROR_ID}-list` : null]
    .filter((id): id is string => id !== null)
    .join(" ");

  return (
    <div style={s.root}>
      {data.repo.private ? null : (
        <p role="note" style={s.warning}>
          {t("preview.publicNotice", { repo: data.repo.full_name })}
        </p>
      )}
      {data.runner.available ? null : (
        <p role="alert" style={s.problem}>
          {t("preview.runnerMissing")}
        </p>
      )}

      <h3 style={s.heading}>{t("preview.filesToCreate")}</h3>
      <ul style={s.list}>
        {files.map((file) => (
          <li key={file.path} style={s.item}>
            <button
              type="button"
              style={s.pathButton}
              aria-pressed={selected?.path === file.path}
              onClick={() => setPicked(file.path)}
            >
              {file.path}
            </button>
            <Badge>{file.editable ? t("preview.editable") : t("preview.readOnly")}</Badge>
            {file.kind === "runner" ? (
              <span style={s.meta}>
                {t("preview.runnerMeta", { size: formatBytes(file.size_bytes), sha: file.sha256 })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>

      {selected && selected.kind !== "workflow" ? <ReadOnlyContent file={selected} /> : null}

      {selected?.kind === "workflow" || !selected ? (
        <div style={s.panel}>
          <textarea
            aria-label={t("preview.workflowEditor")}
            aria-invalid={model.tooLong || violations.length > 0}
            aria-describedby={problemIds || undefined}
            className="mono"
            style={s.editor}
            spellCheck={false}
            value={editorValue}
            onChange={(e) => model.setWorkflowDraft(e.target.value)}
          />
          {model.tooLong ? (
            <p id={`${EDITOR_ERROR_ID}-long`} role="alert" style={s.problem}>
              {t("preview.tooLong")}
            </p>
          ) : null}
          {model.preview.isFetching ? <p role="status" style={s.meta}>{t("preview.checking")}</p> : null}
          {violations.length > 0 ? (
            <div id={`${EDITOR_ERROR_ID}-list`}>
              <p style={s.problem}>{t("preview.violations")}</p>
              <ul style={s.violations}>
                {violations.map((v, i) => (
                  <li key={`${v.rule}-${v.line ?? "x"}-${i}`}>
                    {v.line === null ? v.message : t("preview.violationAt", { line: v.line, message: v.message })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div style={s.actions}>
            <Button size="sm" onClick={model.resetWorkflow} aria-disabled={model.workflowDraft === null ? "true" : undefined}>
              {t("preview.reset")}
            </Button>
            {model.isEdited ? (
              <Button size="sm" aria-pressed={showChanges} onClick={() => setShowChanges((v) => !v)}>
                {showChanges ? t("preview.hideChanges") : t("preview.showChanges")}
              </Button>
            ) : null}
          </div>
          {showChanges && model.isEdited ? (
            <div style={s.diff} role="group" aria-label={t("preview.showChanges")}>
              {diff.map((line, i) => (
                <div
                  key={i}
                  style={{ ...s.diffLine, ...(line.kind === "add" ? s.diffAdd : line.kind === "del" ? s.diffDel : {}) }}
                >
                  <span style={s.diffMark}>
                    {line.kind === "same" ? DIFF_MARK.same : `${DIFF_MARK[line.kind]} ${t(`preview.${DIFF_LABEL_KEY[line.kind]}`)}`}
                  </span>
                  <span>{line.text}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Read-only view of a non-workflow file; runner files show size and hash only (AC-23, AC-25).
 * @param props.file The file.
 * @returns The content, or nothing for a runner file.
 */
function ReadOnlyContent({ file }: { file: CiPreviewFile }) {
  if (file.kind === "runner" || file.contents === null) return null;
  return (
    <pre aria-label={file.path} style={s.readOnly}>
      {file.contents}
    </pre>
  );
}
