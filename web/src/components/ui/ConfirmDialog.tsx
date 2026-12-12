"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useEffect, useId, useRef } from "react";
import styles from "./confirm.module.css";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Red confirm label for destructive actions (default); false renders it in the accent color. */
  destructive?: boolean;
}

/** Confirmation alert with Cancel focused first, the web counterpart of the SwiftUI alert used for session sign-out. */
export function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onCancel, destructive = true }: ConfirmDialogProps) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.alert}
      aria-labelledby={id + "-title"}
      aria-describedby={id + "-message"}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className={styles.body}>
        <h2 id={id + "-title"} className={styles.title}>{title}</h2>
        <p id={id + "-message"} className={styles.message}>{message}</p>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.cancel} onClick={onCancel} autoFocus>{t("Cancel")}</button>
        <button type="button" className={destructive ? styles.destructive : styles.confirm} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}
