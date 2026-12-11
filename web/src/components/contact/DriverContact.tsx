"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Barcode, CircleCheck, Hash, MessageCircle, MessagesSquare, Search, Send } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { Panel, PrimaryButton, uiStyles } from "@/components/ui/controls";
import { api, errorFeedback, type FeedbackMessage } from "@/lib/client";
import {
  IDENTIFIER_HINT,
  IDENTIFIER_LABEL,
  MESSAGE_LIMIT,
  normalizeIdentifier,
  SUGGESTED_MESSAGE,
  validMessage,
  type ContactLookup,
  type IdentifierKind,
} from "@/lib/contact";
import { cx } from "@/lib/cx";
import styles from "@/components/community/community.module.css";

type Recipient = { kind: "vin"; vin: string } | { kind: "plate"; plate: string; token: string; expires: number };

// The server keeps a contact token for 10 minutes; stop 5 seconds early like the iOS app.
const TOKEN_LIFETIME_MS = 595_000;

/** Port of DriverContactView: look up a plate or VIN, write a charging message, and confirm the 202 acceptance. */
export function DriverContact() {
  const { t } = useLanguage();
  const fieldId = useId();
  const [method, setMethod] = useState<IdentifierKind>("plate");
  const [identifier, setIdentifier] = useState("");
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [editedDraft, setDraft] = useState<string | null>(null);
  const draft = editedDraft ?? t(SUGGESTED_MESSAGE);
  const [working, setWorking] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<FeedbackMessage | null>(null);

  const normalized = normalizeIdentifier(method, identifier);

  function clearFeedback() {
    setNotice(null);
    setFailure(null);
  }

  function choose(kind: IdentifierKind) {
    if (kind === method) return;
    setMethod(kind);
    setIdentifier("");
    clearFeedback();
  }

  function reset() {
    setRecipient(null);
    setAccepted(false);
    setIdentifier("");
    setDraft(null);
    clearFeedback();
  }

  async function lookup() {
    if (working || !normalized) return;
    setWorking(true);
    clearFeedback();
    const expires = Date.now() + TOKEN_LIFETIME_MS;
    try {
      const match = await api<ContactLookup>("vehicle-contact/lookup", { method: "POST", body: { [method]: normalized } });
      if (!match?.registered) {
        setNotice(method === "plate"
          ? "No vehicle is available for contact with that plate. Check the plate or try the VIN."
          : "No vehicle is available for contact with that VIN. Check it and try again.");
      } else if (method === "vin") {
        setRecipient({ kind: "vin", vin: normalized });
      } else if (typeof match.contactToken === "string" && match.contactToken) {
        setRecipient({ kind: "plate", plate: normalized, token: match.contactToken, expires });
      } else {
        setFailure("Plate lookup is temporarily unavailable. Try again or use the VIN.");
      }
    } catch (reason) {
      setFailure(errorFeedback(reason));
    } finally {
      setWorking(false);
    }
  }

  async function send(target: Recipient) {
    if (working || !validMessage(draft)) return;
    clearFeedback();
    const body: Record<string, string> = { message: draft.trim() };
    if (target.kind === "vin") {
      body.vin = target.vin;
    } else {
      if (target.expires <= Date.now()) {
        setRecipient(null);
        setIdentifier(target.plate);
        setNotice("This plate lookup expired. Look up the plate again to continue with your saved message.");
        return;
      }
      body.contactToken = target.token;
    }
    setWorking(true);
    try {
      const reply = await api<{ accepted?: boolean }>("vehicle-contact", { method: "POST", body });
      if (reply?.accepted !== true) throw new Error("unexpected");
      reset();
      setAccepted(true);
    } catch (reason) {
      setFailure(reason instanceof Error && reason.message === "unexpected" ? "The request could not be confirmed. Try again." : errorFeedback(reason));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className={styles.column} aria-busy={working}>
      {accepted ? (
        <Panel>
          <h2 className={styles.panelTitle}><CircleCheck size={24} strokeWidth={2.2} aria-hidden />{t("Request accepted")}</h2>
          <p className={styles.muted} role="status">{t("If the driver replies, the conversation will appear in Messages.")}</p>
          <Link href="/messages" className={uiStyles.primary}>{t("View messages")}</Link>
          <button type="button" className={styles.secondary} onClick={reset}>{t("Look up another vehicle")}</button>
        </Panel>
      ) : recipient ? (
        <Panel>
          <h2 className={styles.panelTitle}><MessageCircle size={24} strokeWidth={2.2} aria-hidden />{t("Write a charging message")}</h2>
          <p className={styles.strong}>{recipient.kind === "vin" ? t("VIN ending in {0}", recipient.vin.slice(-4)) : t("Plate {0}", recipient.plate)}</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send(recipient);
            }}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className={styles.fieldBox} style={{ padding: 12 }}>
              <label className={styles.fieldLabel} htmlFor={fieldId + "-message"}>{t("Message")}</label>
              <textarea
                id={fieldId + "-message"}
                className={styles.fieldInput}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setFailure(null);
                }}
                rows={4}
                aria-describedby={fieldId + "-count"}
                disabled={working}
              />
              <span id={fieldId + "-count"} className={cx(styles.counter, draft.length > MESSAGE_LIMIT && styles.counterOver)}>
                {draft.length}/{MESSAGE_LIMIT} {t("· Plain text, without links.")}
              </span>
            </div>
            <PrimaryButton type="submit" disabled={!validMessage(draft)} pending={working} pendingLabel="Submitting…">
              <Send size={18} strokeWidth={2.2} aria-hidden />
              {t("Send request")}
            </PrimaryButton>
          </form>
          <button type="button" className={styles.secondary} onClick={reset} disabled={working}>{t("Choose another vehicle")}</button>
        </Panel>
      ) : (
        <Panel>
          <h2 className={styles.panelTitle}><MessagesSquare size={24} strokeWidth={2.2} aria-hidden />{t("Find a vehicle")}</h2>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void lookup();
            }}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <fieldset className={styles.choices}>
              <legend className="visually-hidden">{t("Look up by")}</legend>
              {(["plate", "vin"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={cx(styles.choice, method === kind && styles.choiceSelected)}
                  aria-pressed={method === kind}
                  onClick={() => choose(kind)}
                  disabled={working}
                >
                  {kind === "plate" ? <Hash size={18} aria-hidden /> : <Barcode size={18} aria-hidden />}
                  {kind === "plate" ? t("Plate") : "VIN"}
                </button>
              ))}
            </fieldset>
            <div className={styles.fieldBox}>
              <input
                className={cx(styles.fieldInput, styles.identifierInput)}
                value={identifier}
                onChange={(event) => {
                  setIdentifier(event.target.value);
                  clearFeedback();
                }}
                placeholder={t(IDENTIFIER_LABEL[method])}
                aria-label={t(IDENTIFIER_LABEL[method])}
                aria-describedby={fieldId + "-hint"}
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                maxLength={48}
                disabled={working}
              />
            </div>
            <p id={fieldId + "-hint"} className={styles.footnote}>
              {method === "plate" ? t("Plate lookup supports Mexican plates. For other plates, use the VIN.") : t(IDENTIFIER_HINT.vin)}
            </p>
            <PrimaryButton type="submit" disabled={!normalized} pending={working} pendingLabel="Looking up…">
              <Search size={18} strokeWidth={2.4} aria-hidden />
              {t("Look up vehicle")}
            </PrimaryButton>
          </form>
        </Panel>
      )}
      {notice && <Feedback text={notice} />}
      {failure && <Feedback text={failure} error />}
    </div>
  );
}
