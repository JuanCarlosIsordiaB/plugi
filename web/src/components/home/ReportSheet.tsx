"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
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
    setBusy(true);
    setFeedback(null);
    try {
      await api(`stations/${stationId}/chargers/${charger.id}/reports`, {
        method: "POST",
        body: minutes === undefined ? { status } : { status, durationMinutes: minutes },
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

      {feedback && <ErrorBox>{feedback}</ErrorBox>}

      <button type="submit" className={styles.submitReport} disabled={busy} aria-busy={busy}>
        {busy && <Spinner />}
        {busy ? t("Submitting…") : t("Submit report")}
      </button>
    </form>
  );
}
