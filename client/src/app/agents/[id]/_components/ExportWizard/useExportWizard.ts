"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useCiInstall, useCiPreview, useCiRepoCheck, useCiZipDownload } from "@/lib/hooks/ci";
import type { Agent, CiExportInputBody, CiPostAs, CiTriggerEvent } from "@devdigest/shared";
import {
  ALWAYS_ON_TRIGGERS,
  LAST_STEP,
  OPTIONAL_TRIGGER,
  PREVIEW_DEBOUNCE_MS,
  WORKFLOW_MAX_LENGTH,
} from "./constants";
import { canContinueFromTarget, deriveTargetState, isValidRepo } from "./helpers";

/** How the wizard was opened. */
export type ExportWizardMode = { kind: "new" } | { kind: "update"; repos: string[]; initialRepo?: string };

/** Options that shape the generated workflow. */
export interface WizardOptions {
  post_as: CiPostAs;
  triggers: CiTriggerEvent[];
}

/** A change of option waiting for the user to accept losing workflow edits (AC-37, AC-153). */
export type OptionChange = Partial<WizardOptions>;

/** Where the files go on the Install step. */
export type InstallChoice = "pr" | "zip";

const DEFAULT_OPTIONS: WizardOptions = { post_as: "github_review", triggers: [...ALWAYS_ON_TRIGGERS] };

/**
 * First repository of an update-mode wizard.
 * @param mode How the wizard was opened.
 * @returns The repository to prefill, or "" in new mode and when several are outdated.
 */
function initialRepoOf(mode: ExportWizardMode): string {
  if (mode.kind === "new") return "";
  if (mode.initialRepo) return mode.initialRepo;
  return mode.repos.length === 1 ? (mode.repos[0] ?? "") : "";
}

/**
 * All state and data of the Export to CI wizard (D12): step, target repository and its check,
 * options, workflow draft with the debounced preview, and the install and zip mutations.
 * Mutations live here so a result survives a step change.
 * @param agent The agent being exported.
 * @param mode How the wizard was opened.
 * @returns The wizard model passed to every step.
 */
export function useExportWizard(agent: Agent, mode: ExportWizardMode) {
  const [step, setStep] = useState(0);
  const [repoInput, setRepoInputState] = useState(() => initialRepoOf(mode));
  const [confirmedRepo, setConfirmedRepo] = useState<string | null>(() => {
    const initial = initialRepoOf(mode);
    return initial && isValidRepo(initial) ? initial : null;
  });
  const [formatError, setFormatError] = useState(false);
  const [options, setOptions] = useState<WizardOptions>(DEFAULT_OPTIONS);
  const [workflowDraft, setWorkflowDraftState] = useState<string | null>(null);
  const [debouncedDraft, setDebouncedDraft] = useState<string | null>(null);
  const [pendingChange, setPendingChange] = useState<OptionChange | null>(null);
  const [installChoice, setInstallChoice] = useState<InstallChoice>("pr");

  const trimmed = repoInput.trim();
  const checkedRepo = confirmedRepo !== null && confirmedRepo === trimmed ? confirmedRepo : null;
  const check = useCiRepoCheck(agent.id, checkedRepo);
  const target = deriveTargetState({
    formatError,
    checkedRepo,
    isPending: check.isPending,
    error: check.error,
    data: check.data,
  });
  const repoReady = canContinueFromTarget(target);

  const tooLong = workflowDraft !== null && workflowDraft.length > WORKFLOW_MAX_LENGTH;
  useEffect(() => {
    if (workflowDraft === null || tooLong) return;
    const timer = setTimeout(() => setDebouncedDraft(workflowDraft), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [workflowDraft, tooLong]);

  const previewDraft = workflowDraft === null ? null : debouncedDraft;
  const previewInput = useMemo<CiExportInputBody | null>(() => {
    if (!repoReady || checkedRepo === null || tooLong) return null;
    return {
      repo: checkedRepo,
      target: "gha",
      post_as: options.post_as,
      triggers: options.triggers,
      ...(previewDraft !== null ? { workflow: previewDraft } : {}),
    };
  }, [repoReady, checkedRepo, tooLong, options, previewDraft]);
  const preview = useCiPreview(agent.id, previewInput);

  const isEdited = workflowDraft !== null && workflowDraft !== preview.data?.generated_workflow;

  /** Input of install and zip: the current draft, not the debounced one. */
  const exportInput = useMemo<CiExportInputBody | null>(() => {
    if (checkedRepo === null) return null;
    return {
      repo: checkedRepo,
      target: "gha",
      post_as: options.post_as,
      triggers: options.triggers,
      ...(workflowDraft !== null ? { workflow: workflowDraft } : {}),
    };
  }, [checkedRepo, options, workflowDraft]);

  const installMutation = useCiInstall(agent.id);
  const zipMutation = useCiZipDownload(agent.id);

  const setRepoInput = useCallback((value: string) => {
    setRepoInputState(value);
    setFormatError(false);
  }, []);

  /** Validates the field and starts the check; a bad format sends no request (AC-9, AC-10). */
  const confirmRepo = useCallback(() => {
    const value = repoInput.trim();
    if (value === "") {
      setConfirmedRepo(null);
      setFormatError(false);
      return;
    }
    if (!isValidRepo(value)) {
      setConfirmedRepo(null);
      setFormatError(true);
      return;
    }
    setFormatError(false);
    setConfirmedRepo(value);
  }, [repoInput]);

  /**
   * Selects one of the outdated repositories of update mode and checks it at once.
   * @param repo `owner/name` to check.
   */
  const pickRepo = useCallback((repo: string) => {
    setRepoInputState(repo);
    setFormatError(false);
    setConfirmedRepo(isValidRepo(repo) ? repo : null);
  }, []);

  const setWorkflowDraft = useCallback((text: string | null) => setWorkflowDraftState(text), []);

  /** Drops the edits and shows the generated workflow again (AC-29). */
  const resetWorkflow = useCallback(() => {
    setWorkflowDraftState(null);
    setDebouncedDraft(null);
  }, []);

  /**
   * Changes an option; with an edited workflow it first asks for confirmation (AC-37, AC-38, AC-153).
   * @param change The option values to change.
   */
  const requestOptionChange = useCallback(
    (change: OptionChange) => {
      if (isEdited) {
        setPendingChange(change);
        return;
      }
      setOptions((prev) => ({ ...prev, ...change }));
    },
    [isEdited],
  );

  /** Applies the waiting change and regenerates the workflow, losing the edits. */
  const confirmOptionChange = useCallback(() => {
    if (pendingChange) setOptions((prev) => ({ ...prev, ...pendingChange }));
    setPendingChange(null);
    resetWorkflow();
  }, [pendingChange, resetWorkflow]);

  /** Keeps the draft and the previous option. */
  const cancelOptionChange = useCallback(() => setPendingChange(null), []);

  /**
   * Toggles the optional `reopened` trigger.
   * @param on Whether it should be on.
   */
  const setReopened = useCallback(
    (on: boolean) => {
      const triggers: CiTriggerEvent[] = [...ALWAYS_ON_TRIGGERS, ...(on ? [OPTIONAL_TRIGGER] : [])];
      requestOptionChange({ triggers });
    },
    [requestOptionChange],
  );

  const goNext = useCallback(() => setStep((v) => Math.min(v + 1, LAST_STEP)), []);
  const goBack = useCallback(() => setStep((v) => Math.max(v - 1, 0)), []);

  /** Opens the pull request with the current files (AC-48). */
  const install = useCallback(() => {
    if (exportInput) installMutation.mutate(exportInput);
  }, [exportInput, installMutation]);

  /** Downloads the files as a zip (AC-51). */
  const downloadZip = useCallback(() => {
    if (exportInput) zipMutation.mutate({ input: exportInput, files: preview.data?.files ?? [] });
  }, [exportInput, zipMutation, preview.data]);

  return {
    agent,
    mode,
    step,
    goNext,
    goBack,
    repoInput,
    setRepoInput,
    confirmRepo,
    pickRepo,
    check,
    target,
    canContinue: step === 0 ? repoReady : true,
    options,
    reopened: options.triggers.includes(OPTIONAL_TRIGGER),
    setReopened,
    requestOptionChange,
    pendingChange,
    confirmOptionChange,
    cancelOptionChange,
    workflowDraft,
    setWorkflowDraft,
    resetWorkflow,
    isEdited,
    tooLong,
    previewInput,
    preview,
    exportInput,
    installChoice,
    setInstallChoice,
    install,
    installMutation,
    downloadZip,
    zipMutation,
    isUpdate: check.data?.mode === "update" || mode.kind === "update",
  };
}

/** The wizard model every step receives. */
export type WizardModel = ReturnType<typeof useExportWizard>;
