"use client";

import { ShieldCheck, ShieldOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Group, GroupRow, RowIcon } from "@/components/ui/Group";
import { CapsuleButton, ErrorBox, FieldInput, PrimaryButton, Progress } from "@/components/ui/controls";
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
          <div className={styles.stack}>
            <ErrorBox>{loadError}</ErrorBox>
            <CapsuleButton tone="tonal" onClick={reload}>Retry</CapsuleButton>
          </div>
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
    <form className={styles.list} onSubmit={submit} noValidate aria-busy={pending}>
      <Group>
        <GroupRow>
          <RowIcon accent={enabled}>{enabled ? <ShieldCheck size={18} strokeWidth={2.2} /> : <ShieldOff size={18} strokeWidth={2.2} />}</RowIcon>
          <span>Authenticator</span>
          <span className={cx(styles.statusPill, enabled ? styles.statusOn : styles.statusOff)}>{enabled ? "Enabled" : "Disabled"}</span>
        </GroupRow>
      </Group>

      {setup && (
        <Group header="Add buscaPila to your authenticator">
          <div className={styles.setup}>
            {qrIsImage && (
              <div className={styles.qr}>
                {/* A server-generated data URL; next/image adds nothing for inline images. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qrCode} alt="Authenticator setup QR code" width={220} height={220} />
              </div>
            )}
            <p className={styles.setupHint}>Use this setup key if you cannot scan the code.</p>
            <span className={styles.secret}>{setup.secret}</span>
          </div>
        </Group>
      )}

      <div className={styles.stack}>
        {enabled || setup ? (
          <>
            <FieldInput
              id="totp-code"
              label="Six-digit authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="000000"
              value={code}
              disabled={pending}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            {enabled ? (
              <CapsuleButton tone="danger" type="submit" disabled={!validAuthCode(code)} pending={pending}>
                Disable two-factor authentication
              </CapsuleButton>
            ) : (
              <PrimaryButton type="submit" disabled={!validAuthCode(code)} pending={pending}>
                Verify and enable
              </PrimaryButton>
            )}
          </>
        ) : (
          <PrimaryButton onClick={startSetup} pending={pending}>
            <ShieldCheck size={18} strokeWidth={2.2} aria-hidden />
            Set up authenticator
          </PrimaryButton>
        )}
        {error && <ErrorBox>{error}</ErrorBox>}
      </div>
    </form>
  );
}
