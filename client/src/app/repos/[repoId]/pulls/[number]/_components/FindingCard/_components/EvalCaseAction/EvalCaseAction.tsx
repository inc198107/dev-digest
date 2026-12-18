"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalCase, FindingRecord } from "@devdigest/shared";
import { EvalCaseEditorModal } from "@/components/eval-case-editor";
import { isInlineCreateCaseError, useCreateEvalCase, useDeleteEvalCase } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { evalCasePath, isResolved } from "./helpers";
import { s } from "./styles";

/**
 * Eval-case action of a FindingCard (SPEC-05 AC-1..AC-7, AC-15..AC-19, AC-141,
 * AC-150). Blocked until the finding is accepted or dismissed, a link once a case exists,
 * a toast with Open / Undo for an active case, the case editor for a draft one.
 * @param props.finding The finding the card shows.
 * @param props.agentId The agent that owns the finding's review.
 * @returns The button, the case link and, for a draft, the editor modal.
 */
export function EvalCaseAction({ finding, agentId }: { finding: FindingRecord; agentId: string }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const create = useCreateEvalCase();
  const remove = useDeleteEvalCase();
  const hintId = React.useId();
  const [draftId, setDraftId] = React.useState<string | null>(null);
  const caseId = finding.eval_case_id ?? null;

  /**
   * Handles a created case: an active one toasts with Open and Undo, a draft opens the editor.
   * @param created The case returned by the API.
   */
  const onCreated = (created: EvalCase) => {
    if (created.status === "draft") {
      setDraftId(created.id);
      return;
    }
    notify.success(t("findingAction.created"), {
      actions: [
        { label: t("findingAction.open"), onClick: () => router.push(evalCasePath(agentId, created.id)) },
        {
          label: t("findingAction.undo"),
          onClick: () => remove.mutate({ id: created.id, agentId }, { onSuccess: () => notify.info(t("findingAction.undone")) }),
        },
      ],
    });
  };

  /** Sends the create request unless one is already in flight (SPEC-05 AC-15). */
  const run = () => {
    if (create.isPending) return;
    create.mutate(finding.id, { onSuccess: onCreated });
  };

  const inlineError = create.isError && isInlineCreateCaseError(create.error) ? create.error.message : null;

  return (
    <>
      <span style={s.wrap}>
        {caseId ? (
          <Link href={evalCasePath(agentId, caseId)} style={s.link}>
            {t("findingAction.inEvalSet")}
          </Link>
        ) : isResolved(finding) ? (
          <Button
            kind="ghost"
            size="sm"
            icon="Plus"
            disabled={create.isPending}
            loading={create.isPending}
            onClick={run}
          >
            {create.isPending ? t("findingAction.creating") : t("findingAction.turnInto")}
          </Button>
        ) : (
          <>
            <Button
              kind="ghost"
              size="sm"
              icon="Plus"
              aria-disabled="true"
              aria-describedby={hintId}
              title={t("findingAction.decideFirst")}
              style={s.blocked}
              onClick={(e) => e.preventDefault()}
            >
              {t("findingAction.turnInto")}
            </Button>
            <span id={hintId} style={s.srOnly}>
              {t("findingAction.decideFirst")}
            </span>
          </>
        )}
        {inlineError && (
          <span role="alert" style={s.error}>
            {inlineError}
          </span>
        )}
      </span>
      {draftId && <EvalCaseEditorModal caseId={draftId} agentId={agentId} onClose={() => setDraftId(null)} />}
    </>
  );
}
