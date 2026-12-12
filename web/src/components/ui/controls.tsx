"use client";

import type { FeedbackMessage } from "@/lib/client";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { CircleAlert, CircleCheck, CircleHelp, Clock, Eye, EyeOff, Info, type LucideProps } from "lucide-react";
import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { type CopyKey } from "@/lib/i18n/messages";
import { cx } from "@/lib/cx";
import { STATUS_TITLES, type ChargerStatus, type Tone } from "@/lib/stations";
import styles from "./ui.module.css";

export function toneClass(tone: Tone): string {
  return styles[`tone-${tone}`];
}

export function statusTone(status: ChargerStatus): Tone {
  if (status === "available") return "available";
  if (status === "occupied") return "occupied";
  if (status === "out_of_service") return "failure";
  return "neutral";
}

export function StatusIcon({ status, ...props }: { status: ChargerStatus } & LucideProps) {
  const Icon = status === "available" ? CircleCheck : status === "occupied" ? Clock : status === "out_of_service" ? CircleAlert : CircleHelp;
  return <Icon aria-hidden {...props} />;
}

export function Spinner({ label }: { label?: string }) {
  return <span className={styles.spinner} role={label ? "status" : undefined} aria-label={label} />;
}

export function Progress({ label }: { label: CopyKey }) {
  const { t } = useLanguage();
  return (
    <div className={styles.progress} role="status">
      <Spinner />
      <span>{t(label)}</span>
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { pending?: boolean; pendingLabel?: CopyKey };

/** Green capsule for the main action of a screen. */
export function PrimaryButton(props: ButtonProps) {
  return <CapsuleButton {...props} tone="primary" />;
}

/**
 * Capsule button family: "primary" (green), "tonal" (wash with green ink) for secondary actions, and
 * "danger" (soft red) for destructive actions. The pending state disables the button and shows a spinner.
 */
export function CapsuleButton({ tone, pending, pendingLabel = "Please wait…", children, className, disabled, type = "button", ...props }: ButtonProps & { tone: "primary" | "tonal" | "danger" }) {
  const { t } = useLanguage();
  return (
    <button
      {...props}
      type={type}
      className={cx(styles.primary, tone === "tonal" && styles.tonal, tone === "danger" && styles.danger, className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
    >
      {pending ? (
        <>
          <Spinner />
          <span>{t(pendingLabel)}</span>
        </>
      ) : children}
    </button>
  );
}

/** Friendly empty state: an icon tile, one line, an optional explanation, and an optional action. */
export function EmptyState({ icon, title, message, action }: { icon: ReactNode; title: string; message?: string; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon} aria-hidden>{icon}</span>
      <p className={styles.emptyTitle}>{title}</p>
      {message && <p className={styles.emptyMessage}>{message}</p>}
      {action && <div className={styles.emptyAction}>{action}</div>}
    </div>
  );
}

export function TextButton({ destructive, className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { destructive?: boolean }) {
  return <button {...props} type={type} className={cx(styles.textButton, destructive && styles.destructive, className)} />;
}

export function ErrorBox({ children }: { children: FeedbackMessage }) {
  const { feedback } = useLanguage();
  return (
    <div className={styles.errorBox} role="alert">
      <CircleAlert size={18} aria-hidden />
      <span>{feedback(children)}</span>
    </div>
  );
}

export function Notice({ children }: { children: string }) {
  const { feedback } = useLanguage();
  return (
    <div className={styles.notice} role="status">
      <Info size={18} aria-hidden />
      <span>{feedback(children)}</span>
    </div>
  );
}

/** Port of mapError(_:retry:) from StationMapView.swift. */
export function MapError({ message, onRetry }: { message: FeedbackMessage; onRetry?: () => void }) {
  const { t, feedback } = useLanguage();
  return (
    <div className={styles.mapError} role="alert">
      <span>{feedback(message)}</span>
      {onRetry && <button type="button" onClick={onRetry}>{t("Retry")}</button>}
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.panel, className)}>{children}</div>;
}

/** Capsule chip with the status symbol (MapStatusChip). */
export function StatusChip({ status, title }: { status: ChargerStatus; title?: string }) {
  const { t } = useLanguage();
  const tone = status === "out_of_service" || status === "unreported" ? "neutral" : statusTone(status);
  return (
    <span className={cx(styles.chip, toneClass(tone))} style={tone === "neutral" ? { color: "var(--green)" } : undefined}>
      <StatusIcon status={status} size={13} strokeWidth={2.4} />
      {title ?? t(STATUS_TITLES[status])}
    </span>
  );
}

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cx(styles.pill, toneClass(tone))}>{children}</span>;
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & { label: string; trailing?: ReactNode; ref?: Ref<HTMLInputElement> };

/** Labeled input card from AuthView.inputField. */
export function FieldInput({ label, trailing, id, ...props }: InputProps) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  return (
    <div className={styles.inputField}>
      <label className={styles.inputLabel} htmlFor={inputId}>{label}</label>
      <div className={styles.inputRow}>
        <input {...props} id={inputId} className={styles.input} />
        {trailing}
      </div>
    </div>
  );
}

export function PasswordInput(props: Omit<InputProps, "type" | "trailing">) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  return (
    <FieldInput
      {...props}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={(
        <button
          type="button"
          className={styles.iconToggle}
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? t("Hide password") : t("Show password")}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      )}
    />
  );
}

export { cx };
export const uiStyles = styles;
