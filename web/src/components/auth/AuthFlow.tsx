"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { CircleCheck, CircleX, KeyRound, Mail, ShieldCheck, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ErrorBox, FieldInput, Notice, PasswordInput, PrimaryButton, TextButton } from "@/components/ui/controls";
import { api, errorFeedback, safeReturnPath, type FeedbackMessage } from "@/lib/client";
import { PASSWORD_REQUIREMENTS, validAuthCode, validNewPassword, validRecoveryToken } from "@/lib/passwords";
import type { CopyKey } from "@/lib/i18n/messages";
import { useSession } from "@/lib/session";
import { GoogleButton } from "./GoogleButton";
import styles from "./auth.module.css";

export type EntryStep = "signIn" | "signUp" | "forgot";

type Step =
  | { kind: EntryStep }
  | { kind: "confirmEmail"; challengeId: string }
  | { kind: "secondFactor"; challengeId: string }
  | { kind: "recoveryCode"; challengeId: string }
  | { kind: "reset"; challengeId: string };

type SessionStepReply = { signedIn: true; newAccount?: true } | { requiresTwoFactor: true; challengeId: string } | { challengeId: string };

const COPY: Record<Step["kind"], { title: CopyKey; subtitle: CopyKey; button: CopyKey; icon?: LucideIcon }> = {
  signIn: { title: "Sign in", subtitle: "Manage your vehicles, messages, and station activity.", button: "Sign in" },
  signUp: { title: "Create account", subtitle: "Connect with EV stations and the driving community.", button: "Create account" },
  forgot: { title: "Forgot password", subtitle: "We'll send a recovery code to your email address.", button: "Send recovery email", icon: Mail },
  confirmEmail: { title: "Verify your email", subtitle: "Check your inbox for the verification code.", button: "Verify code", icon: Mail },
  secondFactor: { title: "Verify your sign-in", subtitle: "Enter the 6-digit code from your authenticator app.", button: "Verify code", icon: ShieldCheck },
  recoveryCode: { title: "Use a recovery code", subtitle: "Enter the recovery code you saved when you turned on two-factor authentication.", button: "Sign in", icon: KeyRound },
  reset: { title: "Reset password", subtitle: "Enter the token from your email and choose a new password.", button: "Reset password", icon: KeyRound },
};

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";

/** Port of AuthView.swift: sign in, sign up, email confirmation, two-factor and password recovery. */
export function AuthFlow({ initial, onOpenSettings }: { initial: EntryStep; onOpenSettings?: () => void }) {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeReturnPath(searchParams.get("next"), "/account");
  const nextQuery = searchParams.get("next") ? "?next=" + encodeURIComponent(next) : "";
  const session = useSession();

  const [step, setStep] = useState<Step>({ kind: initial });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [providers, setProviders] = useState<{ google: boolean } | null>(null);
  const [providerAttempt, setProviderAttempt] = useState(0);
  const [providerFailed, setProviderFailed] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const finishing = useRef(false);

  const copy = COPY[step.kind];
  const Icon = copy.icon;
  const entry = step.kind === "signIn" || step.kind === "signUp";

  // Already signed in: continue to the destination.
  useEffect(() => {
    if (session.status === "signedIn" && !finishing.current) router.replace(next);
  }, [session.status, next, router]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    const controller = new AbortController();
    api<{ google?: boolean }>("auth/providers", { signal: controller.signal })
      .then((result) => {
        setProviders({ google: result.google === true });
        setProviderFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProviderFailed(true);
      });
    return () => controller.abort();
  }, [providerAttempt]);

  useEffect(() => {
    if (step.kind === "confirmEmail" || step.kind === "secondFactor" || step.kind === "recoveryCode" || step.kind === "reset") codeInput.current?.focus();
  }, [step]);

  function move(to: Step) {
    setStep(to);
    setCode("");
    setPassword("");
    setConfirmation("");
    setNotice(null);
    setError(null);
  }

  const finish = useCallback(async (reply: SessionStepReply) => {
    if ("signedIn" in reply) {
      finishing.current = true;
      await session.refresh();
      // New accounts get the optional EV setup first, like AccountAccess.offersVehicleSetup on iOS.
      router.replace(reply.newAccount ? "/vehicles/edit?setup=1&next=" + encodeURIComponent(next) : next);
      return;
    }
    if ("requiresTwoFactor" in reply) move({ kind: "secondFactor", challengeId: reply.challengeId });
    else move({ kind: "confirmEmail", challengeId: reply.challengeId });
  }, [next, router, session]);

  const trimmedEmail = email.trim();
  const trimmedName = name.trim();
  const passwordsMatch = password === confirmation;
  const canSubmit = (() => {
    switch (step.kind) {
      case "signIn": return trimmedEmail.length > 0 && password.length > 0;
      case "signUp": return trimmedName.length > 0 && trimmedEmail.length > 0 && validNewPassword(password) && passwordsMatch;
      case "forgot": return trimmedEmail.length > 0;
      case "confirmEmail":
      case "secondFactor": return validAuthCode(code);
      case "recoveryCode": return code.trim().length > 0;
      case "reset": return validRecoveryToken(code) && validNewPassword(password);
    }
  })();

  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (reason) {
      finishing.current = false;
      setError(errorFeedback(reason));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || pending) return;
    void run(async () => {
      switch (step.kind) {
        case "signIn":
          await finish(await api<SessionStepReply>("session/sign-in", { method: "POST", body: { email: trimmedEmail, password } }));
          break;
        case "signUp":
          await finish(await api<SessionStepReply>("session/sign-up", { method: "POST", body: { name: trimmedName, email: trimmedEmail, password } }));
          break;
        case "confirmEmail":
          await finish(await api<SessionStepReply>("session/verify-email", { method: "POST", body: { code, challengeId: step.challengeId } }));
          break;
        case "secondFactor":
          await finish(await api<SessionStepReply>("session/two-factor", { method: "POST", body: { code, challengeId: step.challengeId } }));
          break;
        case "recoveryCode":
          await finish(await api<SessionStepReply>("session/recovery-code", { method: "POST", body: { code: code.trim(), challengeId: step.challengeId } }));
          break;
        case "forgot": {
          const reply = await api<{ id: string }>("auth/forgot-password", { method: "POST", body: { email: trimmedEmail } });
          move({ kind: "reset", challengeId: reply.id });
          setNotice("If your email is registered, a recovery token will arrive shortly.");
          break;
        }
        case "reset": {
          const headers = { "x-challenge-id": step.challengeId };
          await api("auth/reset-password/verify/" + code, { headers });
          await api("auth/reset-password/" + code, { method: "POST", headers, body: { password } });
          move({ kind: "signIn" });
          setNotice("Your password was updated. Sign in with your new password.");
          break;
        }
      }
    });
  }

  const onGoogleCredential = useCallback((identityToken: string) => {
    void run(async () => finish(await api<SessionStepReply>("session/google", { method: "POST", body: { identityToken } })));
    // run reads the latest pending state through its closure; recreating the callback per render is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finish]);

  const onGoogleError = useCallback((message: string) => setError(message), []);

  return (
    <form className={styles.column} onSubmit={submit} noValidate>
      <div className={styles.header}>
        {Icon ? (
          <div className={styles.badge} aria-hidden>
            <Icon size={26} strokeWidth={2.6} />
          </div>
        ) : (
          <picture>
            <source media="(prefers-reduced-motion: no-preference)" type="image/webp" srcSet="/mascot/mascot-lightning.webp" />
            <Image className={styles.mascot} src="/mascot/mascot-lightning.png" alt="" width={120} height={120} loading="eager" unoptimized />
          </picture>
        )}
        <div className={styles.titles}>
          <h1 className={styles.title}>{t(copy.title)}</h1>
          <p className={styles.subtitle}>{t(copy.subtitle)}</p>
        </div>
      </div>

      {notice && <Notice>{notice}</Notice>}

      {entry && GOOGLE_CLIENT_ID && providers?.google && (
        <div className={styles.providers}>
          <GoogleButton clientId={GOOGLE_CLIENT_ID} disabled={pending} onCredential={onGoogleCredential} onError={onGoogleError} />
          <div className={styles.divider} role="separator"><span>{t("or")}</span></div>
        </div>
      )}
      {entry && GOOGLE_CLIENT_ID && providerFailed && (
        <TextButton onClick={() => setProviderAttempt((value) => value + 1)} disabled={pending}>{t("Retry Google sign-in option")}</TextButton>
      )}

      <div className={styles.fieldGroup}>
        <fieldset className={styles.fields} disabled={pending}>
          {step.kind === "signUp" && (
            <FieldInput label={t("Name")} name="name" autoComplete="name" placeholder={t("Your name")} value={name} onChange={(event) => setName(event.target.value)} />
          )}
          {(step.kind === "signIn" || step.kind === "signUp" || step.kind === "forgot") && (
            <FieldInput
              label={t("Email")}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("name@example.com")}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
          {(step.kind === "confirmEmail" || step.kind === "secondFactor") && (
            <FieldInput
              ref={codeInput}
              label={t("Verification code")}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder={t("6-digit code")}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          )}
          {step.kind === "recoveryCode" && (
            <FieldInput
              ref={codeInput}
              label={t("Recovery code")}
              name="recovery-code"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={64}
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          )}
          {step.kind === "reset" && (
            <FieldInput
              ref={codeInput}
              label={t("Recovery token")}
              name="token"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("Paste token from email")}
              value={code}
              onChange={(event) => setCode(event.target.value.trim().toLowerCase())}
            />
          )}
          {(step.kind === "signIn" || step.kind === "signUp" || step.kind === "reset") && (
            <PasswordInput
              label={step.kind === "reset" ? t("New password") : t("Password")}
              name="password"
              autoComplete={step.kind === "signIn" ? "current-password" : "new-password"}
              placeholder={t("Enter password")}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
          {step.kind === "signUp" && (
            <div className={styles.confirm}>
              <FieldInput
                label={t("Confirm password")}
                name="password-confirmation"
                type="password"
                autoComplete="new-password"
                placeholder={t("Re-enter password")}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                aria-invalid={confirmation.length > 0 && !passwordsMatch}
              />
              {confirmation.length > 0 && !passwordsMatch && <p className={styles.mismatch} role="alert">{t("Passwords do not match.")}</p>}
            </div>
          )}
        </fieldset>
        <Instructions step={step} email={trimmedEmail} password={password} />
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}

      <PrimaryButton type="submit" disabled={!canSubmit} pending={pending}>{t(copy.button)}</PrimaryButton>

      <div className={styles.secondary}>
        {step.kind === "secondFactor" && (
          <button type="button" className={styles.stepLink} onClick={() => move({ kind: "recoveryCode", challengeId: step.challengeId })} disabled={pending}>
            {t("Can't use your authenticator? Use a recovery code")}
          </button>
        )}
        {step.kind === "signIn" ? (
          <>
            <Link href={"/forgot-password" + nextQuery} className={styles.stepLink}>{t("Forgot password?")}</Link>
            <p className={styles.switch}>
              <span>{t("Don't have an account?")}</span>
              <Link href={"/signup" + nextQuery} className={styles.switchLink}>{t("Sign up")}</Link>
            </p>
            {onOpenSettings && (
              <button type="button" className={styles.stepLink} aria-haspopup="dialog" onClick={onOpenSettings}>
                {t("Settings")}
              </button>
            )}
          </>
        ) : step.kind === "signUp" || step.kind === "forgot" ? (
          <Link href={"/login" + nextQuery} className={styles.stepLink}>{t("Back to sign in")}</Link>
        ) : (
          <button type="button" className={styles.stepLink} onClick={() => move({ kind: "signIn" })} disabled={pending}>{t("Back to sign in")}</button>
        )}
      </div>
    </form>
  );
}

function Instructions({ step, email, password }: { step: Step; email: string; password: string }) {
  const { t } = useLanguage();
  let content: ReactNode = null;
  if (step.kind === "signUp") {
    if (password) {
      const valid = validNewPassword(password);
      content = (
        <span className={valid ? styles.valid : styles.invalid}>
          {valid ? <CircleCheck size={15} fill="currentColor" color="var(--paper)" aria-hidden /> : <CircleX size={15} aria-hidden />}
          {valid ? t("Password meets requirements") : t(PASSWORD_REQUIREMENTS)}
        </span>
      );
    } else {
      content = t(PASSWORD_REQUIREMENTS);
    }
  } else if (step.kind === "confirmEmail") {
    content = email ? t("Enter the confirmation code sent to {0}.", email) : t("Enter the confirmation code from your email.");
  } else if (step.kind === "secondFactor") {
    content = t("Enter the code from your authenticator app.");
  } else if (step.kind === "recoveryCode") {
    content = t("This signs you in and turns off two-factor authentication. You can set it up again in your account.");
  } else if (step.kind === "reset") {
    content = t("Enter the recovery token from your email.") + " " + t(PASSWORD_REQUIREMENTS);
  }
  if (!content) return null;
  return <div className={styles.instructions} aria-live="polite">{content}</div>;
}
