"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./ui.module.css";

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Optional trailing toolbar item. */
  action?: ReactNode;
  /** Prevents dismissal while work is pending. */
  locked?: boolean;
}

/**
 * Modal sheet built on the native <dialog> element, which provides focus containment, Escape handling
 * and an inert background. Slides up from the bottom on phones and becomes a centered card on desktop.
 */
export function Sheet({ open, title, onClose, children, action, locked }: SheetProps) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const lockedRef = useRef(locked);
  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    function onCancel(event: Event) {
      event.preventDefault();
      if (!lockedRef.current) onClose();
    }
    function onClick(event: MouseEvent) {
      // A click on the dialog element itself (not its content) lands on the backdrop.
      if (event.target === dialog && !lockedRef.current) onClose();
    }
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onClick);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onClick);
    };
  }, [onClose]);

  return (
    <dialog ref={ref} className={styles.dialog} aria-label={title}>
      {open && (
        <>
          <div className={styles.sheetBar}>
            <button type="button" className={styles.textButton} onClick={onClose} disabled={locked}>{t("Close")}</button>
            <h2 className={styles.sheetTitle}>{title}</h2>
            <div>{action}</div>
          </div>
          <div className={styles.sheetBody}>{children}</div>
        </>
      )}
    </dialog>
  );
}
