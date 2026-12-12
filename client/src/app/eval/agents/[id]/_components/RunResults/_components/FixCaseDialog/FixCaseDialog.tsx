"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, SelectInput, TextInput } from "@devdigest/ui";
import type { EvalCaseResult, EvalPair, EvalPairVerdict, FindingCategory } from "@devdigest/shared";
import { useEvalCase, useUpdateEvalCase } from "@/lib/hooks/eval";
import { CATEGORIES } from "../../constants";
import { applyChange, codeSpans, fixModes, type FixMode } from "../../helpers";
import { s } from "../../styles";

/**
 * Proposes an edit of the live case after a verdict and saves it only on explicit confirm.
 * Skip, Escape and the close button send no request. When the case changed since the run
 * (the result's `case_changed`, or it is gone), only a notice is shown (SPEC-05 AC-105 to
 * AC-108, AC-141, AC-146).
 * @param props.result The case result whose expectation is being fixed.
 * @param props.pair The pair the verdict belongs to.
 * @param props.verdict The stored verdict, which decides the proposals.
 * @param props.onClose Called on skip, close and after a successful save.
 * @returns The modal dialog with a focus trap.
 */
export function FixCaseDialog({
  result,
  pair,
  verdict,
  onClose,
}: {
  result: EvalCaseResult;
  pair: EvalPair;
  verdict: EvalPairVerdict;
  onClose: () => void;
}) {
  const t = useTranslations("eval.fixDialog");
  const editorT = useTranslations("eval.caseEditor");
  const editable = !result.case_changed && result.case_id != null;
  const live = useEvalCase(editable ? result.case_id : null);
  const update = useUpdateEvalCase();
  const finding = result.findings[pair.finding_index];
  const expectation = live.data?.expected_output[pair.expectation_index];
  const modes: FixMode[] = React.useMemo(
    () => (expectation && finding ? fixModes(verdict, expectation, finding.category) : []),
    [expectation, finding, verdict],
  );
  const [picked, setPicked] = React.useState<FixMode | null>(null);
  const [term, setTerm] = React.useState("");
  const [category, setCategory] = React.useState<FindingCategory | null>(null);
  const mode = picked && modes.includes(picked) ? picked : (modes[0] ?? null);
  const chosenCategory = mode === "setCategory" ? (finding?.category ?? null) : (category ?? finding?.category ?? null);
  const suggestions = React.useMemo(
    () =>
      [...codeSpans(finding?.rationale), ...codeSpans(finding?.suggestion)].filter(
        (x, i, all) => all.indexOf(x) === i && !expectation?.must_mention.includes(x),
      ),
    [finding, expectation],
  );

  const next =
    live.data && mode
      ? applyChange(
          live.data.expected_output,
          pair.expectation_index,
          mode === "addTerm" ? { kind: "term", term } : { kind: "category", category: chosenCategory ?? "bug" },
        )
      : null;

  /** Saves the changed expected output with the case's own name and notes. */
  const save = () => {
    if (!live.data || !next) return;
    update.mutate({ id: live.data.id, input: { name: live.data.name, notes: live.data.notes ?? null, expected_output: next } }, { onSuccess: onClose });
  };

  let body: React.ReactNode;
  let showApply = false;
  if (!editable || live.isError || (live.data && (!expectation || !finding))) {
    body = <div>{t("changed")}</div>;
  } else if (!live.data) {
    body = <div role="status">{editorT("loading")}</div>;
  } else {
    showApply = true;
    body = (
      <>
        {modes.length > 1 ? (
          <div role="radiogroup" aria-label={t("title")} style={s.field}>
            {modes.map((m) => (
              <label key={m} style={s.radio}>
                <input type="radio" name="fix-mode" checked={mode === m} onChange={() => setPicked(m)} />
                {m === "addTerm" ? t("addTerm") : t("changeCategory")}
              </label>
            ))}
          </div>
        ) : null}
        {mode === "setCategory" ? <div>{t("setCategory", { category: finding?.category ?? "" })}</div> : null}
        {mode === "addTerm" ? (
          <>
            {modes.length === 1 ? <div>{t("addTerm")}</div> : null}
            {suggestions.length > 0 ? (
              <div style={s.field}>
                <span>{t("pickTerm")}</span>
                <div style={s.chips}>
                  {suggestions.map((x) => (
                    <button
                      key={x}
                      type="button"
                      style={{ ...s.chip, ...(term === x ? s.chipActive : {}) }}
                      aria-pressed={term === x}
                      onClick={() => setTerm(x)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <label style={s.field}>
              {t("termLabel")}
              <TextInput value={term} onChange={setTerm} mono />
            </label>
          </>
        ) : null}
        {mode === "changeCategory" ? (
          <label style={s.field}>
            {t("categoryLabel")}
            <SelectInput value={chosenCategory ?? "bug"} options={[...CATEGORIES]} onChange={(v) => setCategory(v as FindingCategory)} />
          </label>
        ) : null}
        {update.error ? (
          <div role="alert" style={s.inlineError}>
            {update.error.message}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <Modal
      width={480}
      title={t("title")}
      trapFocus
      onClose={onClose}
      footer={
        <div style={s.dialogFooter}>
          <Button kind="ghost" onClick={onClose}>
            {t("skip")}
          </Button>
          {showApply ? (
            <Button kind="primary" loading={update.isPending} disabled={!next} onClick={save}>
              {t("apply")}
            </Button>
          ) : null}
        </div>
      }
    >
      <div style={s.dialogBody}>{body}</div>
    </Modal>
  );
}
