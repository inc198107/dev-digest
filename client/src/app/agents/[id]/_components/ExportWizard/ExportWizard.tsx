"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { Agent } from "@devdigest/shared";
import { ConfigureStep } from "./_components/ConfigureStep";
import { InstallStep } from "./_components/InstallStep";
import { PreviewStep } from "./_components/PreviewStep";
import { TargetStep } from "./_components/TargetStep";
import { CONTINUE_REASON_ID, LAST_STEP, STEP_KEYS } from "./constants";
import { s } from "./styles";
import { useExportWizard, type ExportWizardMode } from "./useExportWizard";

export type { ExportWizardMode };

/** Props of {@link ExportWizard}. */
export interface ExportWizardProps {
  agent: Agent;
  open: boolean;
  onClose: () => void;
  mode: ExportWizardMode;
}

const FOCUSABLE = 'input:not([disabled]), button:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Export to CI wizard. Mounts its state only while open, so every opening starts empty (AC-3).
 * @param props The agent, visibility, close callback and how the wizard was opened.
 * @returns The modal, or nothing when closed.
 */
export function ExportWizard({ open, ...rest }: ExportWizardProps) {
  if (!open) return null;
  return <ExportWizardBody {...rest} />;
}

/**
 * The open wizard: focus handling, close confirmation and the footer.
 * @param props The agent, close callback and mode.
 * @returns The modal.
 */
function ExportWizardBody({ agent, onClose, mode }: Omit<ExportWizardProps, "open">) {
  const t = useTranslations("ci");
  const model = useExportWizard(agent, mode);
  const { step } = model;
  const [confirmClose, setConfirmClose] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  /** Puts focus on the first control of the step, after the Modal focused its panel (AC-148). */
  useEffect(() => {
    bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [step]);

  /** Closes at once, or asks first when the workflow was edited (AC-149). */
  const requestClose = () => {
    if (model.isEdited) setConfirmClose(true);
    else onClose();
  };

  const blocked = step === 0 && !model.canContinue;
  const reason = model.target.kind === "checking" ? t("target.checking", { repo: model.repoInput.trim() }) : t("wizard.continueBlocked");

  const footer = (
    <div style={s.footer}>
      {step > 0 ? (
        <Button kind="ghost" onClick={model.goBack}>
          {t("wizard.back")}
        </Button>
      ) : null}
      <span style={s.spacer} />
      {blocked ? (
        <span id={CONTINUE_REASON_ID} style={s.reason}>
          {reason}
        </span>
      ) : null}
      {step < LAST_STEP ? (
        <Button
          kind="primary"
          aria-disabled={blocked ? "true" : undefined}
          aria-describedby={blocked ? CONTINUE_REASON_ID : undefined}
          onClick={() => {
            if (!blocked) model.goNext();
          }}
        >
          {t("wizard.continue")}
        </Button>
      ) : null}
    </div>
  );

  return (
    <>
      <Modal
        width={760}
        title={t("wizard.title")}
        subtitle={t("wizard.subtitle", { agentName: agent.name })}
        trapFocus
        onClose={requestClose}
        footer={footer}
      >
        <div style={s.stepper}>
          <ExportWizardSteps step={step} labels={STEP_KEYS.map((k) => t(`wizard.steps.${k}`))} />
        </div>
        <div ref={bodyRef} style={s.body}>
          {step === 0 ? <TargetStep model={model} /> : null}
          {step === 1 ? <PreviewStep model={model} /> : null}
          {step === 2 ? <ConfigureStep model={model} /> : null}
          {step === 3 ? <InstallStep model={model} /> : null}
        </div>
      </Modal>
      {confirmClose ? (
        <ConfirmDialog
          title={t("wizard.discardTitle")}
          body={t("wizard.discardBody")}
          confirmLabel={t("wizard.discardConfirm")}
          cancelLabel={t("wizard.keepEditing")}
          onConfirm={onClose}
          onCancel={() => setConfirmClose(false)}
        />
      ) : null}
      {model.pendingChange ? (
        <ConfirmDialog
          title={t("configure.regenerateTitle")}
          body={t("configure.regenerateBody")}
          confirmLabel={t("configure.regenerate")}
          cancelLabel={t("common.cancel")}
          onConfirm={model.confirmOptionChange}
          onCancel={model.cancelOptionChange}
        />
      ) : null}
    </>
  );
}
