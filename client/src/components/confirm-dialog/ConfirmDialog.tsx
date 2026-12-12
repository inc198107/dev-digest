import React from "react";
import { Button, Modal } from "@devdigest/ui";
import { s } from "./styles";

export interface ConfirmDialogProps {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** True while the confirmed action runs: the confirm button shows a spinner and is disabled. */
  pending?: boolean;
  /** Inline error of the confirmed action (SPEC-05 AC-141); rendered in an alert region. */
  error?: React.ReactNode;
  /** Visual kind of the confirm button; `danger` for deletions. */
  confirmKind?: "primary" | "danger";
}

/**
 * Generic confirm dialog on the kit `Modal` with a focus trap: Escape and the X button cancel,
 * the action error stays inside the dialog (SPEC-05 AC-29, AC-141, AC-146).
 * @param props The dialog texts, callbacks, pending flag and inline error.
 * @returns The modal.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  pending = false,
  error,
  confirmKind = "primary",
}: ConfirmDialogProps) {
  return (
    <Modal
      width={460}
      title={title}
      trapFocus
      onClose={onCancel}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button kind={confirmKind} loading={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div>{body}</div>
        {error ? (
          <div role="alert" style={s.error}>
            {error}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
