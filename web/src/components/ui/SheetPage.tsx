import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./ui.module.css";

interface SheetPageProps {
  /** Inline navigation title; leave empty when the screen supplies its own heading. */
  title: string;
  /** Leading navigation: "close" returns to the map; a back link names its destination. */
  leading: { kind: "close"; href?: string } | { kind: "back"; href: string; label: string } | { kind: "custom"; node: ReactNode };
  trailing?: ReactNode;
  children: ReactNode;
}

/**
 * Route-level equivalent of an iOS sheet with a NavigationStack: a sticky inline title bar with Close or Back.
 * Full screen on phones, a centered card on desktop. Each sheet screen keeps its own URL.
 */
export function SheetPage({ title, leading, trailing, children }: SheetPageProps) {
  return (
    <div className={styles.page}>
      <div className={styles.pageCard}>
        <header className={styles.pageBar}>
          <nav className={styles.sheetBar} aria-label="Screen">
            {leading.kind === "custom" ? (
              leading.node
            ) : leading.kind === "close" ? (
              <Link href={leading.href ?? "/"} className={styles.textButton}>Close</Link>
            ) : (
              <Link href={leading.href} className={styles.textButton} style={{ paddingLeft: 4 }}>
                <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
                <span>{leading.label}</span>
              </Link>
            )}
            {title ? <h1 className={styles.sheetTitle}>{title}</h1> : <span />}
            <div>{trailing}</div>
          </nav>
        </header>
        <main className={styles.pageContent}>{children}</main>
      </div>
    </div>
  );
}
