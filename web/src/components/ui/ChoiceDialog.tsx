"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useEffect, useId, useRef } from "react";
import styles from "./confirm.module.css";

interface ChoiceDialogProps<T extends string> {
  open: boolean;
  title: string;
  message: string;
  choices: readonly { value: T; label: string }[];
  onChoose: (value: T) => void;
  onCancel: () => void;
}

/** Web counterpart of a SwiftUI confirmationDialog with several options and Cancel. */
export function ChoiceDialog<T extends string>({ open, title, message, choices, onChoose, onCancel }: ChoiceDialogProps<T>) {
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
      <div className={styles.stack}>
        {choices.map((choice) => (
          <button key={choice.value} type="button" onClick={() => onChoose(choice.value)}>{choice.label}</button>
        ))}
        <button type="button" className={styles.cancelStrong} onClick={onCancel} autoFocus>{t("Cancel")}</button>
      </div>
    </dialog>
  );
}
