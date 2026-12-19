"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, SEV } from "@devdigest/ui";
import {
  DiffViewer,
  type DiffCommentApi,
  type DiffAnnotation,
  type DiffAnnotationsApi,
} from "@/components/diff-viewer";
import {
  usePrComments,
  useCreatePrComment,
  usePrReviews,
  useSmartDiff,
  useFindingAction,
} from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import type { DiffTarget } from "../../_lib/diff-target";
import { FindingCard } from "@/components/finding-card";
import { RoleGroupHeader } from "../RoleGroupHeader";
import { COLLAPSED_ROLES, ROLE_LABEL_KEY } from "./constants";
import { agentIdByFinding, diffFindings, groupFindingFiles, pickLatestReviewPerAgent, severityLabelKey } from "./helpers";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** Deep-link target from the page URL (`?file=&line=`). */
  target?: DiffTarget | null;
}

export function DiffTab({ prId, filesCount, files, canComment, target = null }: DiffTabProps) {
  const t = useTranslations("prReview");
  const tb = useTranslations("brief");
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const { data: smart } = useSmartDiff(prId);
  const create = useCreatePrComment(prId);
  const action = useFindingAction();
  /** Visible by default: drives GitHub comments and finding comments together. */
  const [showComments, setShowComments] = React.useState(true);
  const [smartOrder, setSmartOrder] = React.useState(true);
  const [closed, setClosed] = React.useState<Partial<Record<SmartDiffRole, boolean>>>({});

  const commentCount = comments?.length ?? 0;
  const hasReview = pickLatestReviewPerAgent(reviews ?? []).length > 0;
  const findings = React.useMemo(() => diffFindings(reviews ?? []), [reviews]);
  const agentIds = React.useMemo(() => agentIdByFinding(reviews ?? []), [reviews]);

  const annotations: DiffAnnotationsApi = {
    visible: showComments,
    unmatchedLabel: t("smartDiff.unmatchedFindings"),
    forFile: (path) =>
      findings
        .filter((f) => f.file === path)
        .map((f): DiffAnnotation => {
          const key = severityLabelKey(f.severity);
          return {
            key: `RIGHT:${f.start_line}`,
            id: f.id,
            color: SEV[f.severity].c,
            label: key ? t(`smartDiff.${key}`) : "",
            render: () => (
              <FindingCard
                f={f}
                defaultExpanded
                agentId={agentIds.get(f.id)}
                onAction={(a) => action.mutate({ findingId: f.id, action: a, prId: prId ?? undefined })}
                pending={action.isPending}
              />
            ),
          };
        }),
  };

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : t("smartDiff.postCommentFailed"));
        throw err;
      }
    },
  };

  const byPath = new Map(files.map((f) => [f.path, f]));
  const showSmart = smartOrder && !!smart;
  const targetFile = target?.file ?? null;
  const targetInDiff = targetFile != null && byPath.has(targetFile);
  const targetRole = targetInDiff
    ? smart?.groups.find((g) => g.files.some((f) => f.path === targetFile))?.role
    : undefined;

  /** Opens the group holding the target file; the user can collapse it again afterwards. */
  React.useEffect(() => {
    if (targetRole) setClosed((c) => ({ ...c, [targetRole]: false }));
  }, [targetFile, targetRole]);

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={s.toolbar}>
            <Button kind="ghost" size="sm" onClick={() => setSmartOrder((v) => !v)}>
              {smartOrder ? t("smartDiff.originalOrder") : t("smartDiff.smartOrder")}
            </Button>
            {(commentCount > 0 || findings.length > 0) && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t("smartDiff.commentsToggle", {
                  label: showComments ? t("smartDiff.hideComments") : t("smartDiff.showComments"),
                  count: commentCount + findings.length,
                })}
              </Button>
            )}
          </div>
        }
      >
        {showSmart ? t("smartDiff.groupedByRole") : t("smartDiff.filesChanged")} · {t("smartDiff.filesCount", { count: filesCount })}
      </SectionLabel>
      {!hasReview && <p style={s.note}>{t("smartDiff.noReviewYet")}</p>}
      {target && !targetInDiff && (
        <p role="status" style={s.note}>
          {tb("fileNotInDiff")}
        </p>
      )}
      {showSmart ? (
        <div style={s.groups}>
          {smart.groups.map((g) => {
            const open = !(closed[g.role] ?? COLLAPSED_ROLES.has(g.role));
            const groupFiles = g.files.flatMap((f) => byPath.get(f.path) ?? []);
            const collapsedRole = COLLAPSED_ROLES.has(g.role);
            return (
              <div key={g.role}>
                <RoleGroupHeader
                  label={t(`smartDiff.${ROLE_LABEL_KEY[g.role]}`)}
                  filesCount={g.files.length}
                  findingFiles={hasReview ? groupFindingFiles(g) : null}
                  open={open}
                  onToggle={() => setClosed((c) => ({ ...c, [g.role]: open }))}
                />
                {open && (
                  <div style={s.body}>
                    <DiffViewer
                      files={groupFiles}
                      commenting={commenting}
                      annotations={annotations}
                      defaultOpen={collapsedRole ? () => false : undefined}
                      target={target}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <DiffViewer files={files} commenting={commenting} annotations={annotations} target={target} />
      )}
    </section>
  );
}
