"use client";

import { ArrowLeft } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { CopyKey } from "@/lib/i18n/messages";
import styles from "./mexico.module.css";

const sourceUrl = "https://www.inegi.org.mx/servicios/catalogoUnico.html";

/** Header, centered column and map credit shared by the Mexico pages. */
export function MexicoPageShell({ back, credit, children }: { back: { href: string; label: CopyKey }; credit?: boolean; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.container}>
          <div className={styles.brand}>
            <Image src="/mascot/mascot.png" alt="" width={34} height={34} unoptimized />
            <span>Plugi</span>
          </div>
          <Link href={back.href} className={styles.back}>
            <ArrowLeft aria-hidden size={17} strokeWidth={2.4} />
            {t(back.label)}
          </Link>
        </div>
      </header>
      <main className={styles.main}>
        {children}
        {credit && (
          <footer className={styles.source}>
            <a href={sourceUrl}>{t("State boundaries from INEGI, Marco Geoestadístico, December 2025")}</a>
          </footer>
        )}
      </main>
    </div>
  );
}

/** Charger and station totals; null keeps the layout while they load. */
export function Totals({ counts }: { counts: { chargerCount: number; stationCount: number } | null }) {
  const { locale, t } = useLanguage();
  return (
    <dl className={styles.totals} aria-hidden={counts === null || undefined}>
      <div>
        <dt>{t(counts?.chargerCount === 1 ? "Charger" : "Chargers")}</dt>
        <dd>{counts ? counts.chargerCount.toLocaleString(locale) : "–"}</dd>
      </div>
      <div>
        <dt>{t(counts?.stationCount === 1 ? "Station" : "Stations")}</dt>
        <dd>{counts ? counts.stationCount.toLocaleString(locale) : "–"}</dd>
      </div>
    </dl>
  );
}
