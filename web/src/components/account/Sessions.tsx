"use client";

import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Group, GroupRow, RowIcon } from "@/components/ui/Group";
import { CapsuleButton, EmptyState, ErrorBox, Progress } from "@/components/ui/controls";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { useSession, type CurrentSession } from "@/lib/session";
import styles from "./account.module.css";

interface DeviceSession {
  id: string;
  userAgent: string | null;
  lastUsedAt: string;
}

type Target = { kind: "single"; id: string } | { kind: "all" };


/** Phone-like user agents get a phone icon; everything else a display. */
function isMobile(userAgent: string | null) {
  return userAgent ? /iphone|ipad|android|mobile/i.test(userAgent) : false;
}


/** Port of ActiveSessionsView: list sessions and revoke one or all. */
export function Sessions() {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { ended } = useSession();
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<CurrentSession>("auth/session", { signal: controller.signal }),
      api<DeviceSession[]>("account/sessions", { signal: controller.signal }),
    ])
      .then(([current, list]) => {
        setCurrentId(current.id);
        setSessions(list);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setError(errorFeedback(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  async function revoke(chosen: Target) {
    setTarget(null);
    setPending(true);
    setError(null);
    try {
      if (chosen.kind === "all") {
        await api("account/sessions/delete-all", { method: "POST" });
        ended();
        router.replace("/");
        return;
      }
      await api("account/sessions/" + chosen.id, { method: "DELETE" });
      if (chosen.id === currentId) {
        // The server session is gone; clear the cookies too.
        await api("session/logout", { method: "POST" }).catch(() => undefined);
        ended();
        router.replace("/");
        return;
      }
      setSessions((list) => list?.filter((item) => item.id !== chosen.id) ?? null);
    } catch (reason) {
      setError(errorFeedback(reason));
    } finally {
      setPending(false);
    }
  }

  const all = target?.kind === "all";

  return (
    <div className={styles.list} aria-busy={pending}>
      {sessions ? (
        sessions.length === 0 ? (
          <Group>
            <EmptyState icon={<Monitor size={24} strokeWidth={2.2} />} title={t("No active sessions.")} />
          </Group>
        ) : (
          <>
            <Group header={sessions.length === 1 ? "1 session" : t("{0} sessions", sessions.length)}>
              {sessions.map((item) => {
                const current = item.id === currentId;
                return (
                  <GroupRow key={item.id} className={styles.session}>
                    <RowIcon accent={current}>{isMobile(item.userAgent) ? <Smartphone size={18} strokeWidth={2.2} /> : <Monitor size={18} strokeWidth={2.2} />}</RowIcon>
                    <div className={styles.sessionText}>
                      <span className={styles.sessionTitle}>
                        {current ? t("This session") : t("Other session")}
                        {current && <span className={styles.currentPill}>{t("Current")}</span>}
                      </span>
                      {item.userAgent && <span className={styles.sessionAgent} title={item.userAgent}>{item.userAgent}</span>}
                      <span className={styles.sessionMeta}>{t("Last used")} {dateTimeLabel(item.lastUsedAt, language)}</span>
                    </div>
                    <button
                      type="button"
                      className={styles.inlineDestructive}
                      onClick={() => setTarget({ kind: "single", id: item.id })}
                      disabled={pending}
                      aria-label={current ? t("Sign out this session") : t("Sign out session last used {0}", dateTimeLabel(item.lastUsedAt, language))}
                    >
                      {t("Sign out")}
                    </button>
                  </GroupRow>
                );
              })}
            </Group>
            <CapsuleButton tone="danger" onClick={() => setTarget({ kind: "all" })} disabled={pending}>
              <LogOut size={18} strokeWidth={2.2} aria-hidden />
              {t("Sign out all sessions")}
            </CapsuleButton>
          </>
        )
      ) : !error ? (
        <Progress label="Loading sessions…" />
      ) : null}

      {error && (
        <div className={styles.stack}>
          <ErrorBox>{error}</ErrorBox>
          <CapsuleButton tone="tonal" onClick={() => setAttempt((value) => value + 1)}>{t("Reload sessions")}</CapsuleButton>
        </div>
      )}
      {pending && <Progress label="Please wait…" />}

      <ConfirmDialog
        open={target !== null}
        title={all ? t("Sign out all sessions?") : t("Sign out this session?")}
        message={all ? t("All devices, including this one, will need to sign in again.") : t("The selected session will need to sign in again.")}
        confirmLabel={t("Sign out")}
        onConfirm={() => target && void revoke(target)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}
