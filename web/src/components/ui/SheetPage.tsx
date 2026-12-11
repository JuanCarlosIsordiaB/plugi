"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ChevronLeft, X } from "lucide-react";
import Link from "next/link";
import type { CopyKey } from "@/lib/i18n/messages";
import type { ReactNode } from "react";
import styles from "./ui.module.css";

interface SheetPageProps {
  /** Page heading shown under the navigation bar; leave empty when the screen supplies its own heading. */
  title: CopyKey | "";
  /** One short line under the heading. */
  subtitle?: CopyKey;
  /** Leading navigation: "close" returns to the map; a back link names its destination. */
  leading: { kind: "close"; href?: string } | { kind: "back"; href: string; label: CopyKey } | { kind: "custom"; node: ReactNode };
  trailing?: ReactNode;
  children: ReactNode;
}

/**
 * Route-level equivalent of an iOS sheet with a NavigationStack: a sticky bar with a Close or Back capsule and a
 * large page heading. Full screen on phones, a centered card on desktop. Each sheet screen keeps its own URL.
 */
export function SheetPage({ title, subtitle, leading, trailing, children }: SheetPageProps) {
  const { t } = useLanguage();
  return (
    <div className={styles.page}>
      <div className={styles.pageCard}>
        <header className={styles.pageBar}>
          <nav className={styles.pageNav} aria-label={t("Screen")}>
            {leading.kind === "custom" ? (
              leading.node
            ) : leading.kind === "close" ? (
              <Link href={leading.href ?? "/"} className={styles.navButton}>
                <span className={styles.navButtonFace}>
                  <X size={17} strokeWidth={2.4} aria-hidden />
                  <span>{t("Close")}</span>
                </span>
              </Link>
            ) : (
              <BackButton href={leading.href} label={leading.label} />
            )}
            {trailing && <div className={styles.pageNavTrailing}>{trailing}</div>}
          </nav>
        </header>
        <main className={styles.pageContent}>
          {title && (
            <div className={styles.pageHeading}>
              <h1 className={styles.pageTitle}>{t(title)}</h1>
              {subtitle && <p className={styles.pageSubtitle}>{t(subtitle)}</p>}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

/** Capsule back link used by sheet pages and the Messages bar. */
export function BackButton({ href, label }: { href: string; label: CopyKey }) {
  const { t } = useLanguage();
  return (
    <Link href={href} className={styles.navButton}>
      <span className={styles.navButtonFace}>
        <ChevronLeft size={19} strokeWidth={2.6} aria-hidden />
        <span>{t(label)}</span>
      </span>
    </Link>
  );
}
