"use client";

import { ChevronRight, MessageCircle, MessagesSquare, RefreshCw, SquarePen } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { Panel, Progress, uiStyles } from "@/components/ui/controls";
import { api, errorMessage, isAbort } from "@/lib/client";
import { contactTimestamp, inboxTimestamp, INBOX_PAGE, type ConversationSummary } from "@/lib/contact";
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
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ message: string; before?: string } | null>(null);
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
        if (!isAbort(reason)) setFailure({ message: errorMessage(reason) });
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
      setFailure({ message: errorMessage(reason), before });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  return (
    <div className={styles.column} aria-busy={loading}>
      <div className={styles.largeTitleRow}>
        <h1 className={styles.largeTitle}>Messages</h1>
        <button type="button" className={styles.iconButton} onClick={() => void load()} disabled={loading} aria-label="Refresh messages">
          <RefreshCw size={20} strokeWidth={2.2} aria-hidden />
        </button>
      </div>

      <Link href="/contact?from=messages" className={uiStyles.primary} aria-describedby="new-message-hint">
        <SquarePen size={19} strokeWidth={2.2} aria-hidden />
        New message
      </Link>
      <span id="new-message-hint" hidden>Find a driver by plate or VIN.</span>

      {items && items.length === 0 && !loading && !failure && (
        <Panel>
          <span className={styles.emptyIcon} aria-hidden><MessagesSquare size={24} strokeWidth={2.2} /></span>
          <h2 className={styles.headline}>No conversations yet</h2>
          <p className={styles.muted}>Incoming messages appear here. When you contact a driver, the conversation appears after they reply.</p>
        </Panel>
      )}

      {items && items.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>Conversations</h2>
          <ul style={{ display: "flex", flexDirection: "column", gap: 12, listStyle: "none", margin: 0, padding: 0 }}>
            {items.map((item) => <ConversationRow key={item.id} item={item} now={now} />)}
          </ul>
        </>
      )}

      {loading ? (
        <Progress label="Loading conversations…" />
      ) : failure ? (
        <Panel>
          <Feedback text={failure.message} error />
          <button type="button" className={styles.secondary} onClick={() => void load(failure.before)}>Retry</button>
        </Panel>
      ) : cursor ? (
        <button type="button" className={styles.secondary} onClick={() => void load(cursor)}>Load older conversations</button>
      ) : null}
    </div>
  );
}

function ConversationRow({ item, now }: { item: ConversationSummary; now: number }) {
  const preview = item.latestMessage;
  const sender = preview ? (preview.mine ? "You" : "Other driver") : "Charging conversation";
  return (
    <li>
      <Link href={"/messages/" + item.id} className={styles.conversation}>
        <span className={styles.conversationIcon} aria-hidden>
          <MessageCircle size={19} fill="currentColor" strokeWidth={0} />
        </span>
        <span className={styles.conversationText}>
          <span className={styles.conversationTop}>
            <span className={styles.conversationSender}>{sender}</span>
            <time className={styles.caption} dateTime={item.updatedAt} title={contactTimestamp(item.updatedAt)}>
              {now ? inboxTimestamp(item.updatedAt, now) : contactTimestamp(item.updatedAt)}
            </time>
          </span>
          {preview && <span className={styles.conversationPreview}>{preview.body}</span>}
        </span>
        <ChevronRight size={16} strokeWidth={2.6} className={styles.chevron} aria-hidden />
      </Link>
    </li>
  );
}
