"use client";

import { CircleCheck, Flag, MapPin, Send, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import community from "@/components/community/community.module.css";
import { Panel, PrimaryButton, Progress, uiStyles } from "@/components/ui/controls";
import { COMPLAINT_CATEGORIES, COMPLAINT_CATEGORY_LABELS, COMPLAINT_LIMIT, plainText, type ComplaintCategory } from "@/lib/admin";
import { api, ApiError, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { validId } from "@/lib/contact";
import { cx } from "@/lib/cx";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useSession } from "@/lib/session";
import styles from "./support.module.css";

/** POST /complaints for signed-in users. ?station=<id> attaches a station. */
export function ComplaintForm() {
  const { t } = useLanguage();
  const { status, error, refresh } = useSession();
  const raw = useSearchParams().get("station")?.toLowerCase();
  const stationId = validId(raw) ? raw : null;

  return (
    <Panel>
      <h2 className={community.panelTitle}><Flag size={24} strokeWidth={2.2} aria-hidden />{t("Send a complaint")}</h2>
      {status === "loading" ? (
        <Progress label="Checking your account…" />
      ) : status === "signedIn" ? (
        <Form key={stationId ?? ""} stationId={stationId} />
      ) : error ? (
        <div className={community.actions}>
          <Feedback text={error} error />
          <button type="button" className={community.secondary} onClick={() => void refresh()}>{t("Retry")}</button>
        </div>
      ) : (
        <>
          <p className={community.muted}>{t("Sign in so our team can review your complaint.")}</p>
          <Link href={"/login?next=" + (stationId ? encodeURIComponent("/support?station=" + stationId) : "/support")} className={uiStyles.primary}>{t("Sign in")}</Link>
        </>
      )}
    </Panel>
  );
}

function Form({ stationId }: { stationId: string | null }) {
  const { t } = useLanguage();
  const [category, setCategory] = useState<ComplaintCategory | null>(stationId ? "station" : null);
  const [draft, setDraft] = useState("");
  const [station, setStation] = useState<{ id: string; name: string | null } | null>(stationId ? { id: stationId, name: null } : null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<FeedbackMessage | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [stationNotice, setStationNotice] = useState(false);
  const sentHeading = useRef<HTMLParagraphElement>(null);
  const firstCategory = useRef<HTMLInputElement>(null);
  const restart = useRef(false);
  const id = useId();

  const message = plainText(draft);
  const over = message.length > COMPLAINT_LIMIT;

  // The name is only for display; the complaint can be sent with the ID while it loads or if it fails.
  useEffect(() => {
    if (!stationId) return;
    const controller = new AbortController();
    api<{ name: string }>("stations/" + stationId, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setStation((current) => current && { ...current, name: result.name });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || isAbort(reason)) return;
        if (reason instanceof ApiError && reason.status === 404) {
          setStation(null);
          setStationNotice(true);
        }
      });
    return () => controller.abort();
  }, [stationId]);

  useEffect(() => {
    if (sent) {
      sentHeading.current?.focus();
    } else if (restart.current) {
      restart.current = false;
      firstCategory.current?.focus();
    }
  }, [sent]);

  async function send() {
    if (!category || !message || over || sending) return;
    setSending(true);
    setFailure(null);
    setSignedOut(false);
    try {
      await api("complaints", { method: "POST", body: { category, message, ...(station ? { stationId: station.id } : {}) } });
      setDraft("");
      setSent(true);
    } catch (reason) {
      const status = reason instanceof ApiError ? reason.status : 0;
      setFailure(errorFeedback(reason));
      setSignedOut(status === 401);
      if (status === 404 && station) {
        setStation(null);
        setStationNotice(true);
      }
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <>
        <p ref={sentHeading} tabIndex={-1} role="status" className={styles.sent}>
          <CircleCheck size={20} strokeWidth={2.2} aria-hidden />
          {t("We received your complaint. Our team will review it.")}
        </p>
        {station && <Link href={"/?station=" + station.id} className={uiStyles.primary}>{t("Back to the station")}</Link>}
        <button
          type="button"
          className={community.secondary}
          onClick={() => {
            restart.current = true;
            setSent(false);
          }}
        >
          {t("Send another complaint")}
        </button>
      </>
    );
  }

  return (
    <form
      className={styles.form}
      aria-busy={sending}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {station && (
        <div className={styles.station}>
          <MapPin size={18} strokeWidth={2.2} aria-hidden />
          <span><span>{t("Station")}</span>{station.name ?? t("Selected station")}</span>
          <button type="button" onClick={() => setStation(null)} disabled={sending} aria-label={t("Remove station from complaint")}><X size={17} strokeWidth={2.4} aria-hidden /></button>
        </div>
      )}
      {stationNotice && <Feedback text="That station is no longer available. You can send your complaint without it." />}

      <fieldset className={styles.categories} disabled={sending}>
        <legend>{t("What is it about?")}</legend>
        {COMPLAINT_CATEGORIES.map((value, index) => (
          <label key={value} className={cx(community.choice, styles.category, category === value && community.choiceSelected)}>
            <input
              ref={index === 0 ? firstCategory : undefined}
              type="radio"
              className="visually-hidden"
              name={id + "-category"}
              value={value}
              required
              checked={category === value}
              onChange={() => setCategory(value)}
            />
            {t(COMPLAINT_CATEGORY_LABELS[value])}
          </label>
        ))}
      </fieldset>

      <div className={community.fieldBox} style={{ padding: 12 }}>
        <label className={community.fieldLabel} htmlFor={id + "-message"}>{t("Message")}</label>
        <textarea
          id={id + "-message"}
          className={community.fieldInput}
          rows={5}
          required
          value={draft}
          disabled={sending}
          placeholder={t("Tell us what happened")}
          aria-describedby={id + "-count"}
          aria-invalid={over || undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setFailure(null);
          }}
        />
        <span id={id + "-count"} className={cx(community.counter, over && community.counterOver)}>{message.length}/{COMPLAINT_LIMIT}</span>
      </div>

      <p className={community.footnote}>{t("Your complaint is linked to your account. Plugi administrators will read it and can see your account's name and email.")}</p>
      {failure && <Feedback text={failure} error />}
      {/* A new tab keeps the draft on this page. */}
      {failure && signedOut && <a href="/login" target="_blank" rel="noopener" className={community.secondary}>{t("Sign in in a new tab")}</a>}
      <PrimaryButton type="submit" disabled={!category || !message || over} pending={sending} pendingLabel="Submitting…">
        <Send size={18} strokeWidth={2.2} aria-hidden />
        {t("Send complaint")}
      </PrimaryButton>
    </form>
  );
}
