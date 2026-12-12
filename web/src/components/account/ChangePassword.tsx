"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorBox, PasswordInput, PrimaryButton } from "@/components/ui/controls";
import { api, errorFeedback, type FeedbackMessage } from "@/lib/client";
import { PASSWORD_REQUIREMENTS, validNewPassword } from "@/lib/passwords";
import { useSession } from "@/lib/session";
import styles from "./account.module.css";

/** Port of ChangePasswordView. The API revokes every session, so the BFF clears the cookies on success. */
export function ChangePassword() {
  const { t } = useLanguage();
  const router = useRouter();
  const { ended } = useSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const valid = current.length > 0 && validNewPassword(next);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending) return;
    setPending(true);
    setError(null);
    try {
      await api("account/profile/password", { method: "PUT", body: { currentPassword: current, newPassword: next } });
      ended();
      router.replace("/login?next=" + encodeURIComponent("/account/profile"));
    } catch (reason) {
      setError(errorFeedback(reason));
      setPending(false);
    }
  }

  return (
    <form className={styles.list} onSubmit={submit} noValidate>
      <div className={styles.stack}>
        <PasswordInput
          id="current-password"
          label={t("Current password")}
          autoComplete="current-password"
          value={current}
          disabled={pending}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <PasswordInput
          id="new-password"
          label={t("New password")}
          autoComplete="new-password"
          aria-describedby="new-password-hint"
          value={next}
          disabled={pending}
          onChange={(event) => setNext(event.target.value)}
        />
        <p id="new-password-hint" className={styles.hint}>
          {t(PASSWORD_REQUIREMENTS)} {t("Changing your password signs you out of all sessions.")}
        </p>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <PrimaryButton type="submit" disabled={!valid} pending={pending} pendingLabel="Updating password…">{t("Change password")}</PrimaryButton>
    </form>
  );
}
