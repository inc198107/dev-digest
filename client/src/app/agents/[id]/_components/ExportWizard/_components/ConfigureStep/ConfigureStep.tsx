"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox } from "@devdigest/ui";
import type { CiPostAs, CiSecretStatus } from "@devdigest/shared";
import { ALWAYS_ON_TRIGGERS, CHECK_NAME, POST_AS_OPTIONS } from "../../constants";
import type { WizardModel } from "../../useExportWizard";
import { s } from "./styles";

/** Message key of each "Post results as" option. */
const POST_AS_LABEL: Record<CiPostAs, "githubReview" | "prComment" | "none"> = {
  github_review: "githubReview",
  pr_comment: "prComment",
  none: "none",
};

/**
 * Step 3: triggers, where results are posted, expected secrets and the merge-blocking note (AC-32 to AC-36).
 * @param props.model The wizard model.
 * @returns The step body.
 */
export function ConfigureStep({ model }: { model: WizardModel }) {
  const t = useTranslations("ci");
  const [copied, setCopied] = useState(false);
  const secret: CiSecretStatus = model.preview.data?.openrouter_secret ?? model.check.data?.openrouter_secret ?? "unknown";

  /** Copies the check name; a failed clipboard write leaves the label unchanged. */
  const copyCheckName = async () => {
    try {
      await navigator.clipboard.writeText(CHECK_NAME);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <fieldset style={s.section}>
        <legend style={s.heading}>{t("configure.triggers")}</legend>
        <div style={s.row}>
          {ALWAYS_ON_TRIGGERS.map((trigger) => (
            <Badge key={trigger} mono>
              {trigger} · {t("configure.alwaysOn")}
            </Badge>
          ))}
          <Checkbox checked={model.reopened} onChange={model.setReopened} label="reopened" />
        </div>
      </fieldset>

      <fieldset style={s.section}>
        <legend style={s.heading}>{t("configure.postAs")}</legend>
        {POST_AS_OPTIONS.map((option, i) => (
          <label key={option} style={s.row}>
            <input
              type="radio"
              name="ci-wizard-post-as"
              checked={model.options.post_as === option}
              onChange={() => model.requestOptionChange({ post_as: option })}
            />
            {t(`configure.${POST_AS_LABEL[option]}`)}
            {i === 0 ? <Badge>{t("configure.recommended")}</Badge> : null}
          </label>
        ))}
      </fieldset>

      <section aria-labelledby="ci-wizard-secrets" style={s.section}>
        <h3 id="ci-wizard-secrets" style={{ ...s.heading, margin: 0 }}>
          {t("configure.secrets")}
        </h3>
        <div style={s.row}>
          <span style={s.mono}>OPENROUTER_API_KEY</span>
          <Badge>{t(`secret.${secret}`)}</Badge>
        </div>
        {secret === "unknown" ? <p style={s.note}>{t("configure.secretUnknownHint")}</p> : null}
        <div style={s.row}>
          <span style={s.mono}>GITHUB_TOKEN</span>
          <Badge>{t("secret.ready")}</Badge>
          <span style={s.muted}>{t("configure.githubTokenAuto")}</span>
        </div>
      </section>

      <section aria-labelledby="ci-wizard-merge" style={s.section}>
        <h3 id="ci-wizard-merge" style={{ ...s.heading, margin: 0 }}>
          {t("configure.mergeTitle")}
        </h3>
        <div style={s.row}>{t("configure.failOnValue", { value: t(`failOn.${model.agent.ci_fail_on}`) })}</div>
        <div style={s.row}>
          <span style={s.muted}>{t("configure.checkName")}</span>
          <span style={s.mono}>{CHECK_NAME}</span>
          <Button size="sm" onClick={() => void copyCheckName()}>
            {copied ? t("common.copied") : t("common.copy")}
          </Button>
        </div>
        <p style={s.note}>{t("configure.rulesetNote")}</p>
        <p style={s.note}>{t("configure.noRulesets")}</p>
      </section>
    </div>
  );
}
