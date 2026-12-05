/* FileNotInDiffNotice — inline notice shown on the Overview when a brief link points at a file
   that is not in the loaded diff. Closed by its button or replaced by the next such click.
   With a known repository it offers the file on GitHub, pinned to a commit. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { IconBtn } from "@devdigest/ui";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

interface FileNotInDiffNoticeProps {
  onClose: () => void;
  /** owner/repo; without it no GitHub link is shown. */
  repoFullName?: string | null;
  /** Commit the link is pinned to (indexed SHA, else the brief's head SHA). */
  sha?: string | null;
  /** Server-validated repo-relative path of the clicked brief link. */
  path?: string | null;
  /** Optional 1-based start line. */
  line?: number;
}

/**
 * @param props.onClose - Called when the user dismisses the notice.
 * @param props.repoFullName - owner/repo for the GitHub link; null hides the link.
 * @param props.sha - Commit SHA the GitHub link points at.
 * @param props.path - Repo-relative path of the file the user tried to open.
 * @param props.line - Optional start line for the link anchor.
 * @returns The notice with an optional "Open on GitHub" link and a close button.
 */
export function FileNotInDiffNotice({ onClose, repoFullName, sha, path, line }: FileNotInDiffNoticeProps) {
  const t = useTranslations("brief");
  const href = repoFullName && sha && path ? githubBlobUrl(repoFullName, sha, path, line) : null;
  return (
    <div role="status" style={s.notice}>
      <span style={s.text}>{t("fileNotInDiff")}</span>
      {href && path && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          style={s.link}
          aria-label={`${t("openOnGithub")}: ${path}`}
        >
          {t("openOnGithub")}
        </a>
      )}
      <IconBtn icon="X" label={t("dismiss")} size={26} onClick={onClose} />
    </div>
  );
}
