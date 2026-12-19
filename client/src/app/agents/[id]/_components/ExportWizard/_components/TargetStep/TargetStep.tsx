"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, TextInput } from "@devdigest/ui";
import { API_KEYS_HREF } from "../../constants";
import type { WizardModel } from "../../useExportWizard";
import { s } from "./styles";

const REPO_INPUT_ID = "ci-wizard-repo";
const REPO_STATUS_ID = "ci-wizard-repo-status";

/**
 * Step 1: the target (GitHub Actions only) and the repository with its check (AC-7 to AC-16).
 * @param props.model The wizard model.
 * @returns The step body.
 */
export function TargetStep({ model }: { model: WizardModel }) {
  const t = useTranslations("ci");
  const { target, check, mode, repoInput } = model;
  const repo = repoInput.trim();
  const data = check.data;
  const showFacts = data && (target.kind === "ready" || target.kind === "update" || target.kind === "no_push");
  const outdated = mode.kind === "update" && mode.repos.length > 1 ? mode.repos : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={s.card}>
        <span style={s.cardTitle}>{t("target.gha")}</span>
        <span style={s.cardDesc}>{t("target.ghaDesc")}</span>
      </div>

      {outdated ? (
        <fieldset style={s.group}>
          <legend style={s.label}>{t("target.outdatedRepo")}</legend>
          {outdated.map((r) => (
            <label key={r} style={s.radio}>
              <input
                type="radio"
                name="ci-wizard-outdated"
                checked={repo === r}
                onChange={() => model.pickRepo(r)}
              />
              {r}
            </label>
          ))}
        </fieldset>
      ) : null}

      <div>
        <label htmlFor={REPO_INPUT_ID} style={s.label}>
          {t("target.repoLabel")}
        </label>
        <TextInput
          id={REPO_INPUT_ID}
          mono
          value={repoInput}
          placeholder={t("target.repoHint")}
          onChange={model.setRepoInput}
          onBlur={model.confirmRepo}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              model.confirmRepo();
            }
          }}
          aria-invalid={target.kind === "format"}
          aria-describedby={REPO_STATUS_ID}
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div id={REPO_STATUS_ID} style={{ minHeight: 20 }}>
        {target.kind === "format" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            {t("target.repoFormat")}
          </div>
        ) : null}
        {target.kind === "checking" ? (
          <div role="status" style={{ ...s.message, ...s.info }}>
            {t("target.checking", { repo })}
          </div>
        ) : null}
        {target.kind === "token_missing" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            <Link href={API_KEYS_HREF} style={s.link}>
              {t("common.tokenMissing")}
            </Link>
          </div>
        ) : null}
        {target.kind === "not_found" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            {t("target.notFound")}
          </div>
        ) : null}
        {target.kind === "no_push" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            {t("target.noPush", { repo })}
          </div>
        ) : null}
        {target.kind === "other_agent" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            <span>{t("target.otherAgent", { repo, agentName: data?.installed_agent?.agent_name ?? "" })}</span>
            {data?.installed_agent ? (
              <Link href={`/agents/${data.installed_agent.agent_id}?tab=ci`} style={s.link}>
                {t("target.otherAgentLink")}
              </Link>
            ) : null}
          </div>
        ) : null}
        {target.kind === "failed" ? (
          <div role="alert" style={{ ...s.message, ...s.error }}>
            <span>{t("target.checkFailed", { message: target.message })}</span>
            <Button size="sm" onClick={() => void check.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : null}
        {target.kind === "update" ? (
          <div role="status" style={{ ...s.message, ...s.info }}>
            {t("target.updateMode", { repo })}
          </div>
        ) : null}
      </div>

      {showFacts ? (
        <dl style={s.facts}>
          <div>
            <dt style={{ ...s.factLabel, display: "inline" }}>{t("target.defaultBranch")}</dt>
            <dd style={{ display: "inline", margin: 0 }}>{data.repo.default_branch}</dd>
          </div>
          <div>
            <dt style={{ ...s.factLabel, display: "inline" }}>{t("target.visibility")}</dt>
            <dd style={{ display: "inline", margin: 0 }}>
              {data.repo.private ? t("target.private") : t("target.public")}
            </dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
