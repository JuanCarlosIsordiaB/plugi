"use client";

import { ChevronLeft, CircleUser, MessageCircle, Zap } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";
import { cx } from "@/lib/cx";
import { useSession } from "@/lib/session";
import styles from "./home.module.css";

interface AppHeaderProps {
  ref?: Ref<HTMLElement>;
  /** Which header destination is active. */
  active?: "messages";
}

/** Floating glass header from BuscaPilaHome.header. */
export function AppHeader({ ref, active }: AppHeaderProps) {
  const { status } = useSession();
  const messagesOpen = active === "messages";
  return (
    <header ref={ref} className={styles.header}>
      <div className={styles.headerBar}>
        <Link href="/" className={styles.brand} aria-label={messagesOpen ? "Back to map" : "buscaPila home"}>
          {messagesOpen && <ChevronLeft size={18} strokeWidth={2.6} className={styles.brandBack} aria-hidden />}
          <span className={styles.brandTile} aria-hidden>
            <Zap size={19} strokeWidth={2.2} />
          </span>
          <span className={styles.brandName}>buscaPila</span>
        </Link>
        <nav className={styles.headerNav} aria-label="Main">
          <Link
            href="/messages"
            className={cx(styles.headerButton, messagesOpen && styles.headerButtonSelected)}
            aria-label="Messages"
            aria-current={messagesOpen ? "page" : undefined}
          >
            <span><MessageCircle size={21} strokeWidth={1.9} fill={messagesOpen ? "currentColor" : "none"} aria-hidden /></span>
          </Link>
          <Link href="/account" className={styles.headerButton} aria-label={status === "signedIn" ? "Account" : "Sign in"}>
            <span><CircleUser size={22} strokeWidth={1.8} aria-hidden /></span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
