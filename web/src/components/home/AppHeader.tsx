"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ChevronLeft, CircleUser, MessageCircle, Zap } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { Ref } from "react";
import { cx } from "@/lib/cx";
import { useSession } from "@/lib/session";
import { ChargingGuide } from "./ChargingGuide";
import styles from "./home.module.css";

interface AppHeaderProps {
  ref?: Ref<HTMLElement>;
  /** Which header destination is active. */
  active?: "messages";
}

export function MexicoStatisticsLink() {
  const { t } = useLanguage();
  return (
    <Link href="/mexico" className={styles.headerMexico} aria-label={t("Mexico charging stats")}>
      <Zap size={16} strokeWidth={2.3} aria-hidden />
      <span className={styles.headerMexicoFull}>{t("Mexico charging stats")}</span>
      <span className={styles.headerMexicoShort}>{t("Mexico")}</span>
    </Link>
  );
}

/** Floating glass header from PlugiHome.header. */
export function AppHeader({ ref, active }: AppHeaderProps) {
  const { t } = useLanguage();
  const { status } = useSession();
  const messagesOpen = active === "messages";
  return (
    <header ref={ref} className={styles.header}>
      <div className={styles.headerBar}>
        <Link href="/" className={styles.brand} aria-label={messagesOpen ? t("Back to map") : t("Plugi home")}>
          {messagesOpen && <ChevronLeft size={18} strokeWidth={2.6} className={styles.brandBack} aria-hidden />}
          <Image className={styles.brandMark} src="/mascot/mascot.png" alt="" width={34} height={34} unoptimized />
          <span className={styles.brandName}>Plugi</span>
        </Link>
        {!messagesOpen && <MexicoStatisticsLink />}
        <nav className={styles.headerNav} aria-label={t("Main")}>
          {status === "signedIn" && (
            <Link
              href="/messages"
              className={cx(styles.headerButton, messagesOpen && styles.headerButtonSelected)}
              aria-label={t("Messages")}
              aria-current={messagesOpen ? "page" : undefined}
            >
              <span><MessageCircle size={21} strokeWidth={1.9} fill={messagesOpen ? "currentColor" : "none"} aria-hidden /></span>
            </Link>
          )}
          <ChargingGuide />
          {status === "signedIn" && (
            <Link href="/account" className={styles.headerButton} aria-label={t("Account")}>
              <span><CircleUser size={22} strokeWidth={1.8} aria-hidden /></span>
            </Link>
          )}
          {status === "signedOut" && (
            <Link href="/login" className={styles.headerSignIn}>{t("Sign in")}</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
