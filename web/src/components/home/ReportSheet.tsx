"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Camera } from "lucide-react";
import { useEffect, useState } from "react";
import { CameraSheet } from "@/components/photos/CameraSheet";
import { PhotoTermsSheet } from "@/components/photos/PhotoTermsSheet";
import { UploadStatus } from "@/components/photos/UploadStatus";
import { Sheet } from "@/components/ui/Sheet";
import { usePhotoUpload } from "@/hooks/usePhotoUpload";
import { ErrorBox, Spinner, StatusChip, StatusIcon } from "@/components/ui/controls";
import { api, ApiError, errorFeedback, type FeedbackMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { useSession } from "@/lib/session";
import { connectorsText, STATUS_TITLES, type Charger, type ChargerStatus } from "@/lib/stations";
import styles from "./home.module.css";

interface ReportSheetProps {
  stationId: string;
  charger: Charger | null;
  onClose: () => void;
  onSignIn: () => void;
  onSaved: () => void;
}

const OPTIONS: ChargerStatus[] = ["available", "occupied", "out_of_service"];
const DURATIONS = [15, 30, 60, 120];

/** Port of ChargerReportView (ChargingActions.swift) as a modal sheet. */
export function ReportSheet({ stationId, charger, onClose, onSignIn, onSaved }: ReportSheetProps) {
  const { t } = useLanguage();
  return (
    <Sheet open={charger !== null} title={t("Report charger status")} onClose={onClose}>
      {charger && <ReportForm key={charger.id} stationId={stationId} charger={charger} onSignIn={onSignIn} onSaved={onSaved} />}
    </Sheet>
  );
}

function ReportForm({ stationId, charger, onSignIn, onSaved }: { stationId: string; charger: Charger; onSignIn: () => void; onSaved: () => void }) {
  const { t, language } = useLanguage();
  const { status: sessionStatus } = useSession();
  const [status, setStatus] = useState<ChargerStatus>("available");
  const [duration, setDuration] = useState("30");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);
  const [camera, setCamera] = useState(false);
  const upload = usePhotoUpload(stationId, charger.id);
  const { state: photo } = upload;
  const photoBusy = photo.phase === "uploading" || photo.phase === "terms" || photo.phase === "removing";
  const unauthorized = photo.phase === "error" && photo.unauthorized;

  useEffect(() => {
    if (unauthorized) onSignIn();
  }, [unauthorized, onSignIn]);

  function addPhoto() {
    if (sessionStatus !== "signedIn") {
      onSignIn();
      return;
    }
    setCamera(true);
  }

  async function submit() {
    const minutes = status === "occupied" ? Number(duration) : undefined;
    if (status === "occupied" && (!/^\d+$/.test(duration.trim()) || minutes === undefined || minutes < 1 || minutes > 720)) {
      setFeedback("Enter a duration from 1 to 720 minutes.");
      return;
    }
    if (sessionStatus !== "signedIn") {
      onSignIn();
      return;
    }
    if (photoBusy) return;
    // A blocked photo can't be published, so it is not attached to the report.
    const photoId = photo.phase === "done" && photo.photo.status !== "blocked" ? photo.photo.id : undefined;
    setBusy(true);
    setFeedback(null);
    try {
      await api(`stations/${stationId}/chargers/${charger.id}/reports`, {
        method: "POST",
        body: { status, ...(minutes === undefined ? {} : { durationMinutes: minutes }), ...(photoId ? { photoId } : {}) },
      });
      onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSignIn();
        return;
      }
      setFeedback(errorFeedback(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.report}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className={styles.reportCharger}>
        <h3 className={styles.reportChargerLabel}>{charger.label}</h3>
        <p className={styles.reportConnectors}>{connectorsText(charger, language)}</p>
        <div><StatusChip status={charger.status} /></div>
      </div>

      <fieldset className={styles.reportSection}>
        <legend className={styles.reportHeading}>{t("New status")}</legend>
        <div className={styles.statusCards}>
          {OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={cx(styles.statusCard, status === option && styles[`statusCard-${option}`])}
              onClick={() => setStatus(option)}
              aria-pressed={status === option}
            >
              <StatusIcon status={option} size={22} strokeWidth={2.3} />
              <span>{t(STATUS_TITLES[option])}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {status === "occupied" && (
        <fieldset className={cx(styles.reportSection, styles.durationSection)}>
          <legend className={styles.reportHeading}>{t("Estimated time remaining")}</legend>
          <div className={styles.durationChips}>
            {DURATIONS.map((minutes) => {
              const selected = duration === String(minutes);
              return (
                <button
                  key={minutes}
                  type="button"
                  className={cx(styles.durationChip, selected && styles.durationChipSelected)}
                  onClick={() => setDuration(String(minutes))}
                  aria-pressed={selected}
                >
                  {minutes < 60 ? t("{0} min", minutes) : t("{0} hr", minutes / 60)}
                </button>
              );
            })}
          </div>
          <div className={styles.minutesRow}>
            <label className="visually-hidden" htmlFor="report-minutes">{t("Minutes")}</label>
            <input
              id="report-minutes"
              className={styles.minutesInput}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder={t("Minutes")}
              value={duration}
              onChange={(event) => setDuration(event.target.value.replace(/\D/g, "").slice(0, 3))}
            />
            <span className={styles.mutedText}>min</span>
          </div>
        </fieldset>
      )}

      <section className={styles.reportSection} aria-labelledby="report-photo-heading">
        <h4 id="report-photo-heading" className={styles.reportHeading}>
          {t("Photo")} <span className={styles.optional}>{t("Optional")}</span>
        </h4>
        {photo.phase === "idle" ? (
          <button type="button" className={styles.addPhoto} onClick={addPhoto}>
            <Camera size={20} strokeWidth={2.2} aria-hidden />
            <span>
              <strong>{t("Add photo")}</strong>
              <span className={styles.addPhotoHint}>{t("Show other drivers what this charger looks like.")}</span>
            </span>
          </button>
        ) : (
          <UploadStatus state={photo} preview={upload.preview} onRetry={upload.retry} onRemove={upload.discard} />
        )}
      </section>

      {feedback && <ErrorBox>{feedback}</ErrorBox>}

      <button type="submit" className={styles.submitReport} disabled={busy || photoBusy} aria-busy={busy}>
        {busy && <Spinner />}
        {busy ? t("Submitting…") : photoBusy ? t("Waiting for photo…") : t("Submit report")}
      </button>

      <CameraSheet
        open={camera}
        onClose={() => setCamera(false)}
        onUse={(jpeg) => {
          setCamera(false);
          upload.start(jpeg);
        }}
      />
      <PhotoTermsSheet
        open={photo.phase === "terms"}
        accepting={photo.phase === "terms" && photo.accepting}
        error={photo.phase === "terms" ? photo.error : null}
        onAgree={() => void upload.acceptTerms()}
        onCancel={upload.declineTerms}
      />
    </form>
  );
}
