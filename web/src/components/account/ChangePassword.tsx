"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AccountField, Group } from "@/components/ui/Group";
import { PrimaryButton } from "@/components/ui/controls";
import { api, errorMessage } from "@/lib/client";
import { PASSWORD_REQUIREMENTS, validNewPassword } from "@/lib/passwords";
import { useSession } from "@/lib/session";
import styles from "./account.module.css";

/** Port of ChangePasswordView. The API revokes every session, so the BFF clears the cookies on success. */
export function ChangePassword() {
  const router = useRouter();
  const { ended } = useSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      setError(errorMessage(reason));
      setPending(false);
    }
  }

  return (
    <form className={styles.list} onSubmit={submit} noValidate>
      <Group footer={PASSWORD_REQUIREMENTS + " Changing your password signs you out of all sessions."}>
        <AccountField label="Current password" htmlFor="current-password">
          <input
            id="current-password"
            className={styles.rowInput}
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            value={current}
            disabled={pending}
            onChange={(event) => setCurrent(event.target.value)}
          />
        </AccountField>
        <AccountField label="New password" htmlFor="new-password">
          <input
            id="new-password"
            className={styles.rowInput}
            type="password"
            autoComplete="new-password"
            placeholder="New password"
            value={next}
            disabled={pending}
            onChange={(event) => setNext(event.target.value)}
          />
        </AccountField>
      </Group>
      {error && <p className={styles.rowError} role="alert">{error}</p>}
      <PrimaryButton type="submit" disabled={!valid} pending={pending} pendingLabel="Updating password…">Change password</PrimaryButton>
    </form>
  );
}
