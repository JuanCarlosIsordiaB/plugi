"use client";

import { dateTimeLabel } from "@/lib/i18n/format";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ArrowUp, CircleEllipsis, Hand, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Feedback } from "@/components/community/Feedback";
import { ChoiceDialog } from "@/components/ui/ChoiceDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Progress } from "@/components/ui/controls";
import { BackButton } from "@/components/ui/SheetPage";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import {
  MESSAGE_LIMIT,
  REPORT_REASONS,
  THREAD_PAGE,
  validId,
  validMessage,
  type ContactMessage,
  type ContactThread,
  type ReportReason,
} from "@/lib/contact";
import { cx } from "@/lib/cx";
import styles from "@/components/community/community.module.css";

// Conversations blocked in this browser tab, like AuthSession.blockedConversationIDs on iOS.
const blockedConversations = new Set<string>();

const REASON_LABELS: Record<ReportReason, CopyKey> = { abuse: "Abuse", spam: "Spam", other: "Other" };

function threadPath(id: string, before?: string) {
  return "vehicle-contact/conversations/" + id + (before ? "?before=" + encodeURIComponent(before) : "");
}

function messagesOf(page: ContactThread | undefined, id: string): ContactMessage[] {
  if (!page || page.id !== id || !Array.isArray(page.messages)) throw new Error("invalid");
  return page.messages;
}

function nextCursor(list: ContactMessage[]) {
  return list.length === THREAD_PAGE ? list[0].id : null;
}

/** Collapses line breaks into spaces like ContactThreadView.replyText. */
function replyText(draft: string) {
  return draft.split(/\r?\n/).join(" ").trim();
}

/** Route entry: validates the conversation ID from the URL. */
export function ThreadScreen() {
  const { t } = useLanguage();
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id.toLowerCase() : "";
  if (!validId(id)) {
    return (
      <>
        <ThreadBar />
        <div className={styles.column}>
          <div className={styles.actions}>
            <Feedback text={t("This conversation is no longer available.")} error />
            <Link href="/messages" className={styles.secondary}>{t("Back to Messages")}</Link>
          </div>
        </div>
      </>
    );
  }
  return <Thread key={id} id={id} />;
}

function ThreadBar({ children }: { children?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <nav className={styles.navBar} aria-label={t("Conversation")}>
      <BackButton href="/messages" label="Messages" />
      <h1 className={styles.navTitle}>{t("Conversation")}</h1>
      <div>{children}</div>
    </nav>
  );
}

/** Port of ContactThreadView and ContactBubble. */
function Thread({ id }: { id: string }) {
  const { t, language } = useLanguage();
  const [messages, setMessages] = useState<ContactMessage[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ message: FeedbackMessage; before?: string } | null>(null);
  const [mutating, setMutating] = useState(false);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const [draft, setDraft] = useState("");
  const [blocked, setBlocked] = useState(() => blockedConversations.has(id));
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<ReadonlySet<string>>(() => new Set());
  const [reportErrors, setReportErrors] = useState<Readonly<Record<string, FeedbackMessage>>>({});
  const busy = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const text = replyText(draft);
  const canSend = !mutating && !loading && !blocked && validMessage(text);
  const latestId = messages?.at(-1)?.id;

  useEffect(() => {
    const controller = new AbortController();
    api<ContactThread>(threadPath(id), { signal: controller.signal })
      .then((page) => {
        const list = messagesOf(page, id);
        setMessages(list);
        setCursor(nextCursor(list));
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError({ message: reason instanceof Error && reason.message === "invalid" ? "The conversation could not be read. Try again." : errorFeedback(reason) });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          busy.current = false;
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [id]);

  // Keep the newest message in view when it changes (not when older pages are prepended).
  useEffect(() => {
    if (latestId) end.current?.scrollIntoView({ block: "end" });
  }, [latestId]);

  useEffect(() => {
    if (!menuOpen) return;
    function close(event: MouseEvent) {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  async function load(before?: string) {
    if (busy.current || mutating) return;
    busy.current = true;
    setLoading(true);
    setLoadError(null);
    try {
      const list = messagesOf(await api<ContactThread>(threadPath(id, before)), id);
      if (before) {
        setMessages((current) => {
          const known = new Set((current ?? []).map((message) => message.id));
          return [...list.filter((message) => !known.has(message.id)), ...(current ?? [])];
        });
      } else {
        setMessages(list);
      }
      setCursor(nextCursor(list));
    } catch (reason) {
      const message = reason instanceof Error && reason.message === "invalid" ? "The conversation could not be read. Try again." : errorFeedback(reason);
      setLoadError({ message, before });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  async function reply() {
    if (!canSend) return;
    setMutating(true);
    setActionError(null);
    try {
      const sent = await api<ContactMessage>(`vehicle-contact/conversations/${id}/replies`, { method: "POST", body: { message: text } });
      setDraft("");
      if (sent && typeof sent.id === "string") setMessages((current) => [...(current ?? []), sent]);
    } catch (reason) {
      setActionError(errorFeedback(reason));
    } finally {
      setMutating(false);
    }
  }

  async function block() {
    setConfirmBlock(false);
    if (mutating || loading || blocked) return;
    setMutating(true);
    setActionError(null);
    try {
      await api(`vehicle-contact/conversations/${id}/block`, { method: "POST" });
      blockedConversations.add(id);
      setBlocked(true);
      setDraft("");
    } catch (reason) {
      setActionError(errorFeedback(reason));
    } finally {
      setMutating(false);
    }
  }

  async function report(messageId: string, reason: ReportReason) {
    setReportTarget(null);
    if (reporting || reported.has(messageId)) return;
    setReporting(messageId);
    setReportErrors((current) => {
      const next = { ...current };
      delete next[messageId];
      return next;
    });
    try {
      await api(`vehicle-contact/messages/${messageId}/report`, { method: "POST", body: { reason } });
      setReported((current) => new Set(current).add(messageId));
    } catch (failure) {
      setReportErrors((current) => ({ ...current, [messageId]: errorFeedback(failure) }));
    } finally {
      setReporting(null);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter keeps typing (line breaks become spaces when sent).
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void reply();
    }
  }

  return (
    <>
      <ThreadBar>
        <button type="button" className={styles.iconButton} onClick={() => void load()} disabled={loading || mutating} aria-label={t("Refresh conversation")}>
          <RefreshCw size={20} strokeWidth={2.2} aria-hidden />
        </button>
        {messages && !blocked && (
          <div className={styles.menu} ref={menu}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => setMenuOpen((open) => !open)}
              disabled={loading || mutating}
              aria-label={t("Conversation actions")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <CircleEllipsis size={22} strokeWidth={2} aria-hidden />
            </button>
            {menuOpen && (
              <div className={styles.menuList} role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  autoFocus
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmBlock(true);
                  }}
                >
                  <Hand size={18} aria-hidden />
                  {t("Block driver")}
                </button>
              </div>
            )}
          </div>
        )}
      </ThreadBar>

      <div className={styles.thread} aria-busy={loading}>
        {loadError ? (
          <div className={styles.actions}>
            <Feedback text={loadError.message} error />
            <button type="button" className={styles.secondary} onClick={() => void load(loadError.before)} disabled={loading || mutating}>{t("Retry")}</button>
            {!messages && <Link href="/messages" className={styles.textLink}>{t("Back to Messages")}</Link>}
          </div>
        ) : cursor ? (
          <button type="button" className={styles.secondary} onClick={() => void load(cursor)} disabled={loading || mutating}>{t("Load older messages")}</button>
        ) : null}
        {loading && <Progress label="Loading messages…" />}

        {messages && messages.length === 0 && (
          <p className={styles.muted} style={{ textAlign: "center", padding: "24px 0" }}>{t("There are no visible messages in this conversation.")}</p>
        )}
        {messages && messages.length > 0 && (
          <ol className={styles.bubbles} aria-label={t("Messages")}>
            {messages.map((message) => (
              <li key={message.id} className={cx(styles.bubbleRow, message.mine && styles.bubbleRowMine)}>
                <article className={cx(styles.bubble, message.mine && styles.bubbleMine)}>
                  <span className={styles.bubbleAuthor}>{message.mine ? t("You") : t("Other driver")}</span>
                  <p className={styles.bubbleBody}>{message.body}</p>
                  <time className={styles.bubbleTime} dateTime={message.createdAt}>{dateTimeLabel(message.createdAt, language)}</time>
                </article>
                {!message.mine && (
                  <div className={styles.bubbleMeta}>
                    {reported.has(message.id) ? (
                      <span role="status" style={{ color: "var(--ink)" }}>{t("Message reported.")}</span>
                    ) : (
                      <button
                        type="button"
                        className={styles.reportButton}
                        onClick={() => setReportTarget(message.id)}
                        disabled={reporting === message.id}
                      >
                        {reporting === message.id ? t("Reporting…") : t("Report message")}
                      </button>
                    )}
                    {reportErrors[message.id] && <Feedback text={reportErrors[message.id]} error />}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        <div ref={end} />
      </div>

      {messages && (
        <div className={styles.composer}>
          <div className={styles.composerInner}>
            {actionError && <Feedback text={actionError} error />}
            {blocked ? (
              <p className={styles.feedback} style={{ color: "var(--muted)" }}>
                <Hand size={17} aria-hidden />
                <span>{t("You blocked this driver.")}</span>
              </p>
            ) : (
              <>
                <div className={styles.composerRow}>
                  <textarea
                    className={styles.composerInput}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder={t("Write a reply")}
                    aria-label={t("Reply")}
                    aria-describedby="reply-hint"
                    rows={1}
                    maxLength={MESSAGE_LIMIT * 2}
                    disabled={mutating}
                  />
                  <button type="button" className={styles.sendButton} onClick={() => void reply()} disabled={!canSend} aria-label={t("Send reply")}>
                    <ArrowUp size={20} strokeWidth={2.6} aria-hidden />
                  </button>
                </div>
                <span id="reply-hint" className={cx(styles.counter, styles.composerHint, text.length > MESSAGE_LIMIT && styles.counterOver)}>
                  {draft ? t("{0}/{1} · Plain text, without links.", text.length, MESSAGE_LIMIT) : t("Plain text, without links.")}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmBlock}
        title={t("Block this driver?")}
        message={t("This stops both of you from sending each other charging messages.")}
        confirmLabel={t("Block driver")}
        onConfirm={() => void block()}
        onCancel={() => setConfirmBlock(false)}
      />
      <ChoiceDialog
        open={reportTarget !== null}
        title={t("Report this message")}
        message={t("Select a reason to submit your report for review.")}
        choices={REPORT_REASONS.map((value) => ({ value, label: t(REASON_LABELS[value]) }))}
        onChoose={(reason) => {
          if (reportTarget) void report(reportTarget, reason);
        }}
        onCancel={() => setReportTarget(null)}
      />
    </>
  );
}
