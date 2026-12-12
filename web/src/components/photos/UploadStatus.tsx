"use client";

import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { PhotoUploadState } from "@/hooks/usePhotoUpload";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { photoResultMessage } from "@/lib/photos";
import styles from "./photos.module.css";

interface UploadStatusProps {
  state: PhotoUploadState;
  preview: string | null;
  onRetry: () => void;
  onRemove?: () => void;
}

/** Thumbnail with upload progress and the moderation result. */
export function UploadStatus({ state, preview, onRetry, onRemove }: UploadStatusProps) {
  const { t, feedback } = useLanguage();
  if (state.phase === "idle" || !preview) return null;
  const percent = state.phase === "uploading" ? Math.round(state.fraction * 100) : 100;
  const result = state.phase === "done" ? state.photo.status : null;
  const tone = state.phase === "error" || result === "blocked" ? "failure" : result === "held" ? "occupied" : "available";
  const Icon = tone === "failure" ? CircleAlert : result === "held" ? Clock : CircleCheck;

  return (
    <div className={styles.upload} data-tone={tone}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.uploadThumb} src={preview} alt={t("Selected photo")} />
      <div className={styles.uploadText}>
        {state.phase === "uploading" ? (
          <>
            <span className={styles.uploadTitle}>{state.finishing ? t("Checking photo…") : t("Uploading photo… {0}%", percent)}</span>
            <progress className={styles.uploadBar} max={100} value={state.finishing ? undefined : percent} aria-label={t("Photo upload progress")} />
          </>
        ) : state.phase === "terms" ? (
          <span className={styles.uploadTitle}>{t("Waiting for you to accept the photo rules")}</span>
        ) : state.phase === "removing" ? (
          <span className={styles.uploadTitle} role="status">{t("Removing photo…")}</span>
        ) : (
          <span className={styles.uploadResult} role={state.phase === "error" ? "alert" : "status"}>
            <Icon size={16} strokeWidth={2.3} aria-hidden />
            <span>{state.phase === "error" ? feedback(state.message) : t(photoResultMessage(state.photo.status))}</span>
          </span>
        )}
        <span className={styles.uploadActions}>
          {state.phase === "error" && <button type="button" onClick={onRetry}>{t("Retry")}</button>}
          {onRemove && state.phase !== "removing" && !(state.phase === "error" && state.retry === "remove") && (
            <button type="button" onClick={onRemove}>{t("Remove photo")}</button>
          )}
        </span>
      </div>
    </div>
  );
}
