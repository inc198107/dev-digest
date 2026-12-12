import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Modal, Tabs, TextInput, Textarea } from "@devdigest/ui";
import type { EvalCase } from "@devdigest/shared";
import { EvalStatusLabel, formatCost } from "@/components/eval-run";
import { useActiveEvalRun, useConfirmEvalCase, useEvalCase, useStartEvalRun, useUpdateEvalCase } from "@/lib/hooks/eval";
import { appendSkeleton, expectedToText, isExpectedChanged, msToSeconds, parseExpected } from "./helpers";
import { s } from "./styles";

type InputTab = "diff" | "pr";

/**
 * Editor of one eval case in a focus-trapping modal: name, notes, expected output JSON with a
 * validity badge and a skeleton button, the frozen diff and PR meta as plain text, the
 * last result, Confirm for drafts and Run case (SPEC-05 AC-39..AC-43, AC-48..AC-52, AC-55, AC-74,
 * AC-141, AC-146, AC-147).
 * @param props.caseId The case to edit.
 * @param props.agentId The owning agent, used to start a run of this case.
 * @param props.onClose Called on Escape, the X button and Close.
 * @returns The modal, or its loading / error state.
 */
export function EvalCaseEditorModal({
  caseId,
  agentId,
  onClose,
}: {
  caseId: string;
  agentId: string;
  onClose: () => void;
}) {
  const t = useTranslations("eval.caseEditor");
  const query = useEvalCase(caseId);
  if (!query.data) {
    return (
      <Modal width={520} title={t("close")} trapFocus onClose={onClose}>
        <div style={s.state} role={query.isError ? "alert" : "status"}>
          {query.isError ? t("loadError") : t("loading")}
        </div>
      </Modal>
    );
  }
  return <EditorBody key={query.data.id} stored={query.data} agentId={agentId} onClose={onClose} />;
}

/**
 * @param props.stored The loaded case; the drafts below are initialised from it.
 * @param props.agentId The owning agent.
 * @param props.onClose Close callback.
 * @returns The editor modal.
 */
function EditorBody({ stored, agentId, onClose }: { stored: EvalCase; agentId: string; onClose: () => void }) {
  const t = useTranslations("eval");
  const [name, setName] = React.useState(stored.name);
  const [notes, setNotes] = React.useState(stored.notes ?? "");
  const [text, setText] = React.useState(() => expectedToText(stored.expected_output));
  const [tab, setTab] = React.useState<InputTab>("diff");
  const hintId = React.useId();

  const update = useUpdateEvalCase();
  const confirm = useConfirmEvalCase();
  const startRun = useStartEvalRun(agentId);
  const activeRun = useActiveEvalRun(agentId);

  const parsed = parseExpected(text);
  const dirty =
    name !== stored.name || notes !== (stored.notes ?? "") || isExpectedChanged(text, stored.expected_output);
  const canSave = parsed.ok && dirty && !update.isPending;
  const isDraft = stored.status === "draft";
  const runBlocker = isDraft
    ? t("evalsTab.confirmDraftFirst")
    : dirty
      ? t("caseEditor.saveFirst")
      : activeRun
        ? t("common.runInProgress")
        : null;
  const error = update.error ?? confirm.error ?? startRun.error;
  const last = stored.last_result;
  const seconds = msToSeconds(last?.duration_ms);
  const cost = formatCost(last?.cost_usd);

  /** Clears the previous save error as soon as the user edits again. */
  const edited = () => update.reset();

  /** Sends the drafts; the hook caches the saved case and refreshes the agent's list (AC-47). */
  const save = () => {
    if (!parsed.ok) return;
    update.mutate({
      id: stored.id,
      input: { name, notes: notes.trim() === "" ? null : notes, expected_output: parsed.value },
    });
  };

  /** Starts a run of just this case unless a blocker applies; the button stays focusable (AC-50, AC-51, AC-74). */
  const runCase = () => {
    if (runBlocker || startRun.isPending) return;
    startRun.mutate({ caseIds: [stored.id] });
  };

  /** Appends the skeleton expectation when the JSON is a valid array (AC-43). */
  const addSkeleton = () => {
    const next = appendSkeleton(text);
    if (next !== null) {
      setText(next);
      edited();
    }
  };

  return (
    <Modal
      width={920}
      title={t("caseEditor.title", { name: stored.name })}
      trapFocus
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {runBlocker ? (
            <span id={hintId} style={s.hint}>
              {runBlocker}
            </span>
          ) : (
            <span style={s.hint} />
          )}
          <Button kind="ghost" onClick={onClose}>
            {t("caseEditor.close")}
          </Button>
          <Button
            kind="secondary"
            icon="Play"
            loading={startRun.isPending}
            aria-disabled={runBlocker ? "true" : undefined}
            aria-describedby={runBlocker ? hintId : undefined}
            title={runBlocker ?? undefined}
            onClick={runCase}
          >
            {t("caseEditor.runCase")}
          </Button>
          {isDraft ? (
            <Button kind="secondary" icon="Check" loading={confirm.isPending} onClick={() => confirm.mutate(stored.id)}>
              {confirm.isPending ? t("caseEditor.confirming") : t("caseEditor.confirm")}
            </Button>
          ) : null}
          <Button kind="primary" icon="Check" disabled={!canSave} loading={update.isPending} onClick={save}>
            {update.isPending ? t("caseEditor.saving") : t("caseEditor.save")}
          </Button>
        </div>
      }
    >
      <div style={s.grid}>
        <div style={s.left}>
          {isDraft ? <div style={s.banner}>{t("caseEditor.draftBanner")}</div> : null}
          <div style={s.fields}>
            <label style={s.label}>
              {t("caseEditor.nameLabel")}
              <TextInput
                value={name}
                mono
                onChange={(v) => {
                  setName(v);
                  edited();
                }}
              />
            </label>
            <label style={s.label}>
              {t("caseEditor.notesLabel")}
              <Textarea
                value={notes}
                rows={2}
                onChange={(v) => {
                  setNotes(v);
                  edited();
                }}
              />
            </label>
            <div style={s.typeRow}>
              <span>{t("caseEditor.typeLabel")}</span>
              <Badge>{t(`common.type.${stored.type}`)}</Badge>
            </div>
          </div>
          <div style={s.inputLabel}>{t("caseEditor.inputLabel")}</div>
          <Tabs
            value={tab}
            onChange={(k) => setTab(k as InputTab)}
            pad="0 16px"
            tabs={[
              { key: "diff", label: t("caseEditor.tabs.diff") },
              { key: "pr", label: t("caseEditor.tabs.prMeta") },
            ]}
          />
          <div style={s.pane}>
            {tab === "diff" ? (
              <pre className="mono" style={s.pre}>
                {stored.input_diff}
              </pre>
            ) : (
              <dl style={s.meta}>
                <dt style={s.metaKey}>{t("caseEditor.pr.number")}</dt>
                <dd style={s.metaValue}>{stored.input_meta.number}</dd>
                <dt style={s.metaKey}>{t("caseEditor.pr.repo")}</dt>
                <dd style={s.metaValue}>{stored.input_meta.repo_full_name}</dd>
                <dt style={s.metaKey}>{t("caseEditor.pr.title")}</dt>
                <dd style={s.metaValue}>{stored.input_meta.title}</dd>
                <dt style={s.metaKey}>{t("caseEditor.pr.body")}</dt>
                <dd style={s.metaValue}>{stored.input_meta.body}</dd>
                <dt style={s.metaKey}>{t("caseEditor.pr.headSha")}</dt>
                <dd style={s.metaValue}>{stored.input_meta.head_sha}</dd>
              </dl>
            )}
          </div>
        </div>
        <div style={s.right}>
          <div style={s.expectedHead}>
            <span style={s.expectedTitle}>{t("caseEditor.expectedOutput")}</span>
            <Badge
              icon={parsed.ok ? "Check" : "AlertTriangle"}
              color={parsed.ok ? "var(--ok)" : "var(--crit)"}
              bg={parsed.ok ? "var(--ok-bg)" : "var(--crit-bg)"}
            >
              <span role="status">{parsed.ok ? t("caseEditor.validJson") : t("caseEditor.invalidJson")}</span>
            </Badge>
            <Button
              kind="ghost"
              size="sm"
              icon="Plus"
              style={s.skeletonBtn}
              disabled={!parsed.ok || !Array.isArray(parsed.value)}
              onClick={addSkeleton}
            >
              {t("caseEditor.findingSkeleton")}
            </Button>
          </div>
          <label style={s.label}>
            <span style={s.srOnly}>
              {t("caseEditor.expectedOutput")}
            </span>
            <Textarea
              value={text}
              mono
              rows={14}
              onChange={(v) => {
                setText(v);
                edited();
              }}
            />
          </label>
          <div style={s.result}>
            <strong>{t("caseEditor.lastResult")}</strong>
            <EvalStatusLabel status={last ? last.status : "never_run"} />
            {last ? (
              <>
                <span>{t("caseEditor.lastResultCounts", { expected: last.expected, matched: last.matched })}</span>
                {last.near_misses > 0 ? <span>{t("caseEditor.nearMissCount", { count: last.near_misses })}</span> : null}
                <span>{seconds ? t("common.durationSeconds", { seconds }) : t("common.dash")}</span>
                <span>{cost ?? t("common.dash")}</span>
              </>
            ) : null}
          </div>
          {error ? (
            <div role="alert" style={s.error}>
              {error.message}
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
