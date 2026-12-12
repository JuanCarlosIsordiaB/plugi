"use client";

import { useEffect, useState } from "react";
import { Group, GroupButton, GroupRow } from "@/components/ui/Group";
import { Progress } from "@/components/ui/controls";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import styles from "./account.module.css";

interface BlockedUser {
  id: string;
  label: string;
  blockedAt: string;
}

/** Blocked photo authors (GET/DELETE /account/blocked-users). Labels never identify the person. */
export function BlockedUsers() {
  const { t, feedback, language } = useLanguage();
  const [blocked, setBlocked] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ blocked: BlockedUser[] }>("account/blocked-users", { signal: controller.signal })
      .then((result) => {
        setBlocked(result.blocked);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setError(errorFeedback(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  async function unblock(id: string) {
    setRemoving(id);
    setError(null);
    try {
      await api("account/blocked-users/" + encodeURIComponent(id), { method: "DELETE" });
      setBlocked((list) => list?.filter((item) => item.id !== id) ?? null);
    } catch (reason) {
      setError(errorFeedback(reason));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className={styles.list} aria-busy={removing !== null}>
      {blocked ? (
        <Group footer={t("Blocked authors' photos are hidden for you. Unblocking shows them again.")}>
          {blocked.length === 0 && <GroupRow><span className={styles.rowMuted}>{t("You haven't blocked anyone.")}</span></GroupRow>}
          {blocked.map((item) => (
            <GroupRow key={item.id}>
              <div className={styles.rowText}>
                <span className={styles.rowHeadline}>{feedback(item.label)}</span>
                <span className={styles.rowMuted}>{t("Blocked {0}", dateTimeLabel(item.blockedAt, language))}</span>
              </div>
              <button
                type="button"
                className={styles.rowAction}
                onClick={() => void unblock(item.id)}
                disabled={removing !== null}
                aria-label={t("Unblock {0}, blocked {1}", feedback(item.label), dateTimeLabel(item.blockedAt, language))}
              >
                {removing === item.id ? t("Unblocking…") : t("Unblock")}
              </button>
            </GroupRow>
          ))}
        </Group>
      ) : !error ? (
        <Progress label="Loading blocked users…" />
      ) : null}

      {error && (
        <Group>
          <GroupRow><span className={styles.rowError} role="alert">{feedback(error)}</span></GroupRow>
          {!blocked && <GroupButton onClick={() => setAttempt((value) => value + 1)}>{t("Retry")}</GroupButton>}
        </Group>
      )}
    </div>
  );
}
