"use client";

import { Ban, Car, Plug, ScanFace } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import type { FeedbackMessage } from "@/lib/client";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ErrorBox, PrimaryButton, TextButton } from "@/components/ui/controls";
import styles from "./photos.module.css";

interface PhotoTermsSheetProps {
  open: boolean;
  accepting: boolean;
  error: FeedbackMessage | null;
  onAgree: () => void;
  onCancel: () => void;
}

const RULES = [
  { icon: Plug, title: "Photograph the station or charger only", text: "Show the station and its access, or the charger, its connectors, and its screen or signs." },
  { icon: ScanFace, title: "No faces in focus", text: "Wait until nobody is in the shot, or frame it without people." },
  { icon: Car, title: "No license plates", text: "Keep vehicle plates out of the frame." },
  { icon: Ban, title: "No offensive content", text: "Photos with offensive or unrelated content are removed, and repeated violations suspend uploads." },
] as const;

/** Photo rules shown before the first upload (the API answers 428 until they are accepted). */
export function PhotoTermsSheet({ open, accepting, error, onAgree, onCancel }: PhotoTermsSheetProps) {
  const { t } = useLanguage();
  return (
    <Sheet open={open} title={t("Photo rules")} onClose={onCancel} locked={accepting}>
      <div className={styles.terms}>
        <p className={styles.termsIntro}>
          {t("Station and charger photos are public and help other drivers find the right place to charge. Before you share one, please agree to these rules.")}
        </p>
        <ul className={styles.termsList}>
          {RULES.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <span className={styles.termsIcon} aria-hidden><Icon size={20} strokeWidth={2} /></span>
              <span>
                <strong>{t(title)}</strong>
                <span className={styles.termsText}>{t(text)}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className={styles.termsNote}>{t("Location data is removed from your photo before it leaves this device.")}</p>
        {error && <ErrorBox>{error}</ErrorBox>}
        <PrimaryButton onClick={onAgree} pending={accepting} pendingLabel="Saving…">{t("Agree and continue")}</PrimaryButton>
        <TextButton onClick={onCancel} disabled={accepting}>{t("Not now")}</TextButton>
      </div>
    </Sheet>
  );
}
