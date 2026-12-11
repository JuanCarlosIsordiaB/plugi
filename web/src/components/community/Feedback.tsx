"use client";

import type { FeedbackMessage } from "@/lib/client";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { CircleAlert, Info } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./community.module.css";

/** Port of ContactFeedback: a red error or a green informational label. */
export function Feedback({ text, error }: { text: FeedbackMessage; error?: boolean }) {
  const { feedback } = useLanguage();
  return (
    <p className={cx(styles.feedback, error && styles.feedbackError)} role={error ? "alert" : "status"}>
      {error ? <CircleAlert size={17} aria-hidden /> : <Info size={17} aria-hidden />}
      <span>{feedback(text)}</span>
    </p>
  );
}
