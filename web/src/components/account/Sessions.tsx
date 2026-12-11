"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Group, GroupButton, GroupRow } from "@/components/ui/Group";
import { Progress } from "@/components/ui/controls";
import { api, errorMessage, isAbort } from "@/lib/client";
import { useSession, type CurrentSession } from "@/lib/session";
import styles from "./account.module.css";

interface DeviceSession {
  id: string;
  userAgent: string | null;
  lastUsedAt: string;
}

type Target = { kind: "single"; id: string } | { kind: "all" };

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

function formatDate(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateTime.format(new Date(time)) : value;
}

/** Port of ActiveSessionsView: list sessions and revoke one or all. */
export function Sessions() {
  const router = useRouter();
  const { ended } = useSession();
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        if (!isAbort(reason)) setError(errorMessage(reason));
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
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  const all = target?.kind === "all";

  return (
    <div className={styles.list} aria-busy={pending}>
      {sessions ? (
        <>
          <Group>
            {sessions.length === 0 && <GroupRow>No active sessions.</GroupRow>}
            {sessions.map((item) => (
              <GroupRow key={item.id}>
                <div className={styles.rowText}>
                  <span className={styles.rowHeadline}>{item.id === currentId ? "This session" : "Other session"}</span>
                  {item.userAgent && <span className={styles.rowCaption}>{item.userAgent}</span>}
                  <span className={styles.rowMuted}>Last used {formatDate(item.lastUsedAt)}</span>
                  <button type="button" className={styles.inlineDestructive} onClick={() => setTarget({ kind: "single", id: item.id })} disabled={pending}>
                    Sign out this session
                  </button>
                </div>
              </GroupRow>
            ))}
          </Group>
          {sessions.length > 0 && (
            <Group>
              <GroupButton destructive onClick={() => setTarget({ kind: "all" })} disabled={pending}>Sign out all sessions</GroupButton>
            </Group>
          )}
        </>
      ) : !error ? (
        <Progress label="Loading sessions…" />
      ) : null}

      {error && (
        <Group>
          <GroupRow><span className={styles.rowError} role="alert">{error}</span></GroupRow>
          <GroupButton onClick={() => setAttempt((value) => value + 1)}>Reload sessions</GroupButton>
        </Group>
      )}
      {pending && <Progress label="Please wait…" />}

      <ConfirmDialog
        open={target !== null}
        title={all ? "Sign out all sessions?" : "Sign out this session?"}
        message={all ? "All devices, including this one, will need to sign in again." : "The selected session will need to sign in again."}
        confirmLabel="Sign out"
        onConfirm={() => target && void revoke(target)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}
