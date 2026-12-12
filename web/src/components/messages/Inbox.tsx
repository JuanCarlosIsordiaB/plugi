"use client";

import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ChevronRight, MessageCircle, MessagesSquare, RefreshCw, SquarePen } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { EmptyState, Panel, Progress, uiStyles } from "@/components/ui/controls";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { inboxTimestamp, INBOX_PAGE, type ConversationSummary } from "@/lib/contact";
import { useWallClock } from "@/hooks/useNow";
import styles from "@/components/community/community.module.css";

interface InboxPage {
  conversations: ConversationSummary[];
}

function inboxPath(before?: string) {
  return "vehicle-contact/conversations" + (before ? "?before=" + encodeURIComponent(before) : "");
}

function conversationsOf(page: InboxPage | undefined): ConversationSummary[] {
  return Array.isArray(page?.conversations) ? page.conversations : [];
}

function nextCursor(list: ConversationSummary[]) {
  return list.length === INBOX_PAGE ? list[list.length - 1].id : null;
}

function merge(current: ConversationSummary[] | null, page: ConversationSummary[], before?: string) {
  if (!before || !current) return page;
  const known = new Set(current.map((item) => item.id));
  return [...current, ...page.filter((item) => !known.has(item.id))];
}

/** Port of InboxView: conversations newest first, 50 per page, with "Load older conversations". */
export function Inbox() {
  const { t } = useLanguage();
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ message: FeedbackMessage; before?: string } | null>(null);
  const busy = useRef(true);

  const now = useWallClock();

  useEffect(() => {
    const controller = new AbortController();
    api<InboxPage>(inboxPath(), { signal: controller.signal })
      .then((page) => {
        const list = conversationsOf(page);
        setItems(list);
        setCursor(nextCursor(list));
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setFailure({ message: errorFeedback(reason) });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          busy.current = false;
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  async function load(before?: string) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailure(null);
    try {
      const list = conversationsOf(await api<InboxPage>(inboxPath(before)));
      setItems((current) => merge(current, list, before));
      setCursor(nextCursor(list));
    } catch (reason) {
      setFailure({ message: errorFeedback(reason), before });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  const empty = items !== null && items.length === 0 && !loading && !failure;
  const newMessage = (
    <Link href="/contact?from=messages" className={uiStyles.primary} aria-describedby="new-message-hint">
      <SquarePen size={19} strokeWidth={2.2} aria-hidden />
      {t("New message")}
    </Link>
  );

  return (
    <div className={styles.column} aria-busy={loading}>
      <div className={styles.largeTitleRow}>
        <h1 className={styles.largeTitle}>{t("Messages")}</h1>
        <button type="button" className={styles.iconButton} onClick={() => void load()} disabled={loading} aria-label={t("Refresh messages")}>
          <RefreshCw size={20} strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      {!empty && newMessage}
      <span id="new-message-hint" hidden>{t("Find a driver by plate or VIN.")}</span>

      {empty && (
        <Panel>
          <EmptyState
            icon={<MessagesSquare size={24} strokeWidth={2.2} />}
            title={t("No conversations yet")}
            message={t("Incoming messages appear here. When you contact a driver, the conversation appears after they reply.")}
            action={newMessage}
          />
        </Panel>
      )}

      {items && items.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>{t("Conversations")}</h2>
          <ul className={styles.cardList}>
            {items.map((item) => <ConversationRow key={item.id} item={item} now={now} />)}
          </ul>
        </>
      )}

      {loading ? (
        <Progress label="Loading conversations…" />
      ) : failure ? (
        <div className={styles.actions}>
          <Feedback text={failure.message} error />
          <button type="button" className={styles.secondary} onClick={() => void load(failure.before)}>{t("Retry")}</button>
        </div>
      ) : cursor ? (
        <button type="button" className={styles.secondary} onClick={() => void load(cursor)}>{t("Load older conversations")}</button>
      ) : null}
    </div>
  );
}

function ConversationRow({ item, now }: { item: ConversationSummary; now: number }) {
  const { t, language } = useLanguage();
  const preview = item.latestMessage;
  const sender = t(preview ? preview.mine ? "You" : "Other driver" : "Charging conversation");
  return (
    <li>
      <Link href={"/messages/" + item.id} className={styles.conversation}>
        <span className={styles.conversationIcon} aria-hidden>
          <MessageCircle size={19} fill="currentColor" strokeWidth={0} />
        </span>
        <span className={styles.conversationText}>
          <span className={styles.conversationTop}>
            <span className={styles.conversationSender}>{sender}</span>
            <time className={styles.caption} dateTime={item.updatedAt} title={dateTimeLabel(item.updatedAt, language)}>
              {now ? inboxTimestamp(item.updatedAt, now, language) : dateTimeLabel(item.updatedAt, language)}
            </time>
          </span>
          {preview && <span className={styles.conversationPreview}>{preview.body}</span>}
        </span>
        <ChevronRight size={18} strokeWidth={2.4} className={styles.chevron} aria-hidden />
      </Link>
    </li>
  );
}
