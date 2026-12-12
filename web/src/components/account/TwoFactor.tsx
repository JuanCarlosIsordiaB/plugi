"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Group, GroupRow, RowIcon } from "@/components/ui/Group";
import { CapsuleButton, ErrorBox, FieldInput, PasswordInput, PrimaryButton, Progress } from "@/components/ui/controls";
import { api, errorFeedback, type FeedbackMessage } from "@/lib/client";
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
  const { t } = useLanguage();
  const { profile, setProfile, error: loadError, reload } = useProfile();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);

  if (!profile) {
    if (loadError) {
      return (
        <div className={styles.list}>
          <div className={styles.stack}>
            <ErrorBox>{loadError}</ErrorBox>
            <CapsuleButton tone="tonal" onClick={reload}>{t("Retry")}</CapsuleButton>
          </div>
        </div>
      );
    }
    return <Progress label="Loading…" />;
  }

  const enabled = profile.twoFactorEnabled;
  const usesPassword = profile.canChangePassword !== false;

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(errorFeedback(reason));
    } finally {
      setPending(false);
    }
  }

  function startSetup() {
    void run(async () => {
      const result = await api<Setup>("account/2fa/enable", { method: "POST", body: usesPassword ? { password } : {} });
      setSetup(result);
      setPassword("");
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !profile) return;
    if (!enabled && !setup) {
      if (!usesPassword || password) startSetup();
      return;
    }
    if (!validAuthCode(code)) return;
    void run(async () => {
      const reply = await api<{ recoveryCode?: string }>(`account/2fa/${enabled ? "disable" : "verify"}/${code}`, { method: "POST" });
      setRecoveryCode(reply.recoveryCode ?? null);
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
          <span>{t("Authenticator")}</span>
          <span className={cx(styles.statusPill, enabled ? styles.statusOn : styles.statusOff)}>{enabled ? t("Enabled") : t("Disabled")}</span>
        </GroupRow>
      </Group>

      {recoveryCode && (
        <Group header={t("Save your recovery code")}>
          <div className={styles.setup} role="status">
            <p className={styles.setupHint}>{t("If you lose your authenticator, this code signs you in once and turns off two-factor authentication. Store it somewhere safe: it won't be shown again.")}</p>
            <span className={styles.secret}>{recoveryCode}</span>
            <CapsuleButton tone="tonal" onClick={() => setRecoveryCode(null)}>{t("I saved it")}</CapsuleButton>
          </div>
        </Group>
      )}

      {setup && (
        <Group header={t("Add Plugi to your authenticator")}>
          <div className={styles.setup}>
            {qrIsImage && (
              <div className={styles.qr}>
                {/* A server-generated data URL; next/image adds nothing for inline images. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qrCode} alt={t("Authenticator setup QR code")} width={220} height={220} />
              </div>
            )}
            <p className={styles.setupHint}>{t("Use this setup key if you cannot scan the code.")}</p>
            <span className={styles.secret}>{setup.secret}</span>
          </div>
        </Group>
      )}

      <div className={styles.stack}>
        {enabled || setup ? (
          <>
            <FieldInput
              id="totp-code"
              label={t("Six-digit authenticator code")}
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
                {t("Disable two-factor authentication")}
              </CapsuleButton>
            ) : (
              <PrimaryButton type="submit" disabled={!validAuthCode(code)} pending={pending}>
                {t("Verify and enable")}
              </PrimaryButton>
            )}
          </>
        ) : (
          <>
            {usesPassword && (
              <PasswordInput
                label={t("Password")}
                name="password"
                autoComplete="current-password"
                placeholder={t("Enter your password to confirm it's you.")}
                value={password}
                disabled={pending}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
            <PrimaryButton type="submit" disabled={usesPassword && !password} pending={pending}>
              <ShieldCheck size={18} strokeWidth={2.2} aria-hidden />
              {t("Set up authenticator")}
            </PrimaryButton>
          </>
        )}
        {error && <ErrorBox>{error}</ErrorBox>}
      </div>
    </form>
  );
}
