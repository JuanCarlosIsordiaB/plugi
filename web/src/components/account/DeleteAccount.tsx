"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AccountField, Group, GroupButton, GroupRow } from "@/components/ui/Group";
import { PrimaryButton, Progress } from "@/components/ui/controls";
import { api, ApiError, errorFeedback, type FeedbackMessage } from "@/lib/client";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useSession } from "@/lib/session";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

const RETURN_PATH = "/account/delete";

/**
 * Permanent account deletion (POST /account/delete). Password accounts confirm with their password, and
 * accounts with two-factor authentication also send a 6-digit code;
 * provider-only accounts must have signed in within the last 10 minutes. The API revokes every session,
 * and the BFF clears the session cookies on success.
 */
export function DeleteAccount() {
  const router = useRouter();
  const { t, feedback } = useLanguage();
  const { ended, signOut } = useSession();
  const { profile, error: loadError, reload } = useProfile();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const usesPassword = profile?.canChangePassword !== false;
  const needsCode = profile?.twoFactorEnabled === true;
  const ready = (!usesPassword || password.length > 0) && (!needsCode || /^\d{6}$/.test(code));

  function review(event: FormEvent) {
    event.preventDefault();
    if (pending || !ready) return;
    setError(null);
    setConfirming(true);
  }

  async function remove() {
    setConfirming(false);
    setPending(true);
    setError(null);
    try {
      await api("account/delete", {
        method: "POST",
        body: { ...(usesPassword ? { password } : {}), ...(needsCode ? { code } : {}) },
      });
      // A full navigation: marking the session ended here would let AccountGate redirect to sign-in first.
      // The BFF already cleared the cookies, so the reloaded app starts signed out.
      window.location.replace("/");
    } catch (reason) {
      setPending(false);
      if (reason instanceof ApiError && reason.status === 400) {
        if (needsCode) setError(usesPassword ? "Check your password and authentication code." : "The authentication code is incorrect.");
        else setError(usesPassword ? "The password is incorrect." : errorFeedback(reason));
        return;
      }
      if (reason instanceof ApiError && reason.status === 403) {
        setError("For your security, sign in again, then delete your account within 10 minutes.");
        return;
      }
      if (reason instanceof ApiError && reason.status === 401) {
        ended();
        router.replace("/login?next=" + encodeURIComponent(RETURN_PATH));
        return;
      }
      if (reason instanceof ApiError && reason.status === 409) {
        setError("Your account is already being deleted. This can take a moment.");
        return;
      }
      setError(errorFeedback(reason));
    }
  }

  async function signInAgain() {
    setPending(true);
    try {
      await signOut();
    } catch {
      // The sign-in screen still works when the logout call fails; the new session replaces the old one.
    }
    router.replace("/login?next=" + encodeURIComponent(RETURN_PATH));
  }

  if (!profile) {
    return (
      <div className={styles.list}>
        {loadError ? (
          <Group>
            <GroupRow><span className={styles.rowError} role="alert">{feedback(loadError)}</span></GroupRow>
            <GroupButton onClick={reload}>{t("Retry")}</GroupButton>
          </Group>
        ) : <Progress label="Loading account…" />}
      </div>
    );
  }

  return (
    <form className={styles.list} onSubmit={review} noValidate>
      <Group
        header={t("What gets deleted")}
        footer={t("Charger status reports you made stay on the map without your name. This can't be undone.")}
      >
        <GroupRow>
          <span className={styles.rowCaption}>
            {t("Your profile, sessions, sign-in methods, favorites, vehicle, conversations, station and charger photos, complaints, and blocked users are permanently deleted.")}
          </span>
        </GroupRow>
      </Group>

      {usesPassword ? (
        <Group footer={t("Enter your password to confirm it's you.")}>
          <AccountField label={t("Password")} htmlFor="delete-password">
            <input
              id="delete-password"
              className={styles.rowInput}
              type="password"
              autoComplete="current-password"
              placeholder={t("Password")}
              value={password}
              disabled={pending}
              onChange={(event) => setPassword(event.target.value)}
            />
          </AccountField>
        </Group>
      ) : null}

      {needsCode && (
        <Group footer={t("Enter the 6-digit code from your authenticator app.")}>
          <AccountField label={t("Authentication code")} htmlFor="delete-code">
            <input
              id="delete-code"
              className={styles.rowInput}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="123456"
              value={code}
              disabled={pending}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </AccountField>
        </Group>
      )}

      {!usesPassword && (
        <Group footer={t("You signed in with Google or Apple. If you signed in more than 10 minutes ago, sign in again first.")}>
          <GroupButton onClick={() => void signInAgain()} disabled={pending}>{t("Sign in again")}</GroupButton>
        </Group>
      )}

      {error && <p className={styles.rowError} role="alert">{feedback(error)}</p>}

      <PrimaryButton
        type="submit"
        className={styles.dangerButton}
        disabled={!ready}
        pending={pending}
        pendingLabel="Deleting account…"
      >
        {t("Delete account")}
      </PrimaryButton>

      <ConfirmDialog
        open={confirming}
        title={t("Delete your account?")}
        message={t("Your account and its data will be permanently deleted and you'll be signed out on every device.")}
        confirmLabel={t("Delete")}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}
