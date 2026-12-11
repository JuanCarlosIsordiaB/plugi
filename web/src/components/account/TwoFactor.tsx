"use client";

import { useState, type FormEvent } from "react";
import { AccountField, Group, GroupButton, GroupRow, groupStyles } from "@/components/ui/Group";
import { Progress } from "@/components/ui/controls";
import { api, errorMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { validAuthCode } from "@/lib/passwords";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

interface Setup {
  secret: string;
  qrCode: string;
}

/** Port of AuthenticatorSettings: set up, verify, or disable TOTP. */
export function TwoFactor() {
  const { profile, setProfile, error: loadError, reload } = useProfile();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) {
    if (loadError) {
      return (
        <div className={styles.list}>
          <Group>
            <GroupRow><span className={styles.rowError} role="alert">{loadError}</span></GroupRow>
            <GroupButton onClick={reload}>Retry</GroupButton>
          </Group>
        </div>
      );
    }
    return <Progress label="Loading…" />;
  }

  const enabled = profile.twoFactorEnabled;

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  function startSetup() {
    void run(async () => {
      const result = await api<Setup>("account/2fa/enable", { method: "POST" });
      setSetup(result);
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!validAuthCode(code) || pending || !profile) return;
    void run(async () => {
      await api(`account/2fa/${enabled ? "disable" : "verify"}/${code}`, { method: "POST" });
      setProfile({ ...profile, twoFactorEnabled: !enabled });
      setSetup(null);
      setCode("");
    });
  }

  const qrIsImage = setup?.qrCode.startsWith("data:image/") ?? false;

  return (
    <form className={styles.list} onSubmit={submit} noValidate>
      <Group>
        <GroupRow>
          <span>Authenticator</span>
          <span className={groupStyles.rowValue}>{enabled ? "Enabled" : "Disabled"}</span>
        </GroupRow>
      </Group>

      {setup && (
        <Group header="Add buscaPila to your authenticator">
          {qrIsImage && (
            <div className={styles.qr}>
              {/* A server-generated data URL; next/image adds nothing for inline images. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qrCode} alt="Authenticator setup QR code" width={220} height={220} />
            </div>
          )}
          <GroupRow><span className={styles.rowMuted} style={{ font: "var(--body)" }}>Use this setup key if you cannot scan the code.</span></GroupRow>
          <GroupRow><span className={styles.secret}>{setup.secret}</span></GroupRow>
        </Group>
      )}

      <Group>
        {enabled || setup ? (
          <>
            <AccountField label="Six-digit authenticator code" htmlFor="totp-code">
              <input
                id="totp-code"
                className={styles.rowInput}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="Six-digit authenticator code"
                value={code}
                disabled={pending}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </AccountField>
            <button
              type="submit"
              className={cx(groupStyles.groupRow, enabled && groupStyles.destructive)}
              style={enabled ? undefined : { color: "var(--green)" }}
              disabled={!validAuthCode(code) || pending}
            >
              {enabled ? "Disable two-factor authentication" : "Verify and enable"}
            </button>
          </>
        ) : (
          <button type="button" className={groupStyles.groupRow} style={{ color: "var(--green)" }} onClick={startSetup} disabled={pending}>
            Set up authenticator
          </button>
        )}
        {error && <GroupRow><span className={styles.rowError} role="alert">{error}</span></GroupRow>}
        {pending && <GroupRow><span className={styles.rowMuted}>Please wait…</span></GroupRow>}
      </Group>
    </form>
  );
}
