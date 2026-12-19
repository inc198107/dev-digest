"use client";

import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { ciZipSlug } from "@/lib/hooks/ci";
import type { InstallChoice, WizardModel } from "../../useExportWizard";
import { INSTALL_REASON_ID, SCOPE_MISSING_CODE, safeWebUrl, secretsUrl } from "./helpers";
import { s } from "./styles";

/**
 * Step 4: choose where the files go and install (AC-39 to AC-51, AC-144, AC-145).
 * @param props.model The wizard model.
 * @returns The step body, or the success view after a pull request was opened.
 */
export function InstallStep({ model }: { model: WizardModel }) {
  const t = useTranslations("ci");
  const preview = model.preview.data;
  const files = preview?.files ?? [];
  const repo = preview?.repo.full_name ?? model.exportInput?.repo ?? "";

  if (model.installMutation.isSuccess) {
    const prUrl = safeWebUrl(model.installMutation.data.pr_url);
    return (
      <div style={s.root}>
        <h3 style={s.heading}>{t("install.successTitle")}</h3>
        {prUrl ? (
          <a href={prUrl} target="_blank" rel="noopener noreferrer">
            {t("install.viewPr")}
          </a>
        ) : null}
        <ol style={s.list}>
          <li>{t("install.checklistReview")}</li>
          <li>
            {t("install.checklistSecret")}{" "}
            <a href={secretsUrl(repo)} target="_blank" rel="noopener noreferrer">
              {t("install.checklistSecretLink")}
            </a>
          </li>
          <li>{t("install.checklistMerge")}</li>
          <li>{t("install.checklistRuleset")}</li>
        </ol>
      </div>
    );
  }

  const active = model.installChoice === "zip" ? model.zipMutation : model.installMutation;
  const pending = active.isPending;
  const hasProblems = (preview?.violations.length ?? 0) > 0 || model.tooLong;
  const runnerMissing = preview ? !preview.runner.available : false;
  const reason = hasProblems ? t("install.fixWorkflow") : runnerMissing ? t("preview.runnerMissing") : null;
  const blocked = reason !== null || !preview;

  /** Starts the chosen install; a blocked button does nothing (AC-28, AC-41, AC-164). */
  const run = () => {
    if (blocked || pending) return;
    if (model.installChoice === "zip") model.downloadZip();
    else model.install();
  };

  const error = active.error;
  const errorText =
    error instanceof ApiError && error.code === SCOPE_MISSING_CODE
      ? t("install.scopeMissing")
      : error
        ? t("install.failed", { message: error.message })
        : null;

  const label = pending
    ? t("install.installing")
    : model.installChoice === "zip"
      ? t("install.zipButton")
      : model.isUpdate
        ? t("install.update")
        : t("install.install");

  return (
    <div style={s.root}>
      <ChoiceOption
        value="pr"
        model={model}
        title={t("install.openPr")}
        body={t("install.openPrBody", { repo, count: files.length })}
        badge={t("install.recommended")}
      />
      <ChoiceOption
        value="zip"
        model={model}
        title={t("install.zip")}
        body={t("install.zipBody", { slug: ciZipSlug(files) })}
      />

      <div style={s.actions}>
        <Button
          kind="primary"
          loading={pending}
          aria-disabled={blocked ? "true" : undefined}
          aria-describedby={reason ? INSTALL_REASON_ID : undefined}
          onClick={run}
        >
          {label}
        </Button>
        {reason ? (
          <span id={INSTALL_REASON_ID} style={s.reason}>
            {reason}
          </span>
        ) : null}
      </div>

      {errorText ? (
        <div style={s.actions}>
          <p role="alert" style={s.problem}>
            {errorText}
          </p>
          <Button size="sm" onClick={run}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}

      {model.zipMutation.isSuccess && model.installChoice === "zip" ? (
        <p role="status" style={s.muted}>
          {t("install.zipDone", { file: model.zipMutation.data })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One install option as a radio with its description.
 * @param props.value Option value.
 * @param props.model The wizard model.
 * @param props.title Option title.
 * @param props.body Option description.
 * @param props.badge Optional badge, shown on the recommended option.
 * @returns The labelled radio.
 */
function ChoiceOption({
  value,
  model,
  title,
  body,
  badge,
}: {
  value: InstallChoice;
  model: WizardModel;
  title: string;
  body: string;
  badge?: string;
}) {
  return (
    <label style={s.option}>
      <input
        type="radio"
        name="ci-wizard-install-choice"
        checked={model.installChoice === value}
        onChange={() => model.setInstallChoice(value)}
      />
      <span>
        <span style={s.optionTitle}>
          {title}
          {badge ? <Badge>{badge}</Badge> : null}
        </span>
        <span style={s.muted}>{body}</span>
      </span>
    </label>
  );
}
