"use client";

import { ArrowLeft, MapPin, Zap } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CapsuleButton, ErrorBox, Progress } from "@/components/ui/controls";
import { PageTitle, useLanguage } from "@/lib/i18n/LanguageProvider";
import { fetchMexicoStatistics, type MexicoStatistics, type StateStatistics } from "@/lib/mexico-statistics";
import styles from "./mexico.module.css";

const title = "Electric chargers in Mexico";
const sourceUrl = "https://www.inegi.org.mx/servicios/catalogoUnico.html";

type LoadState = { kind: "loading" | "error" } | { kind: "ready"; data: MexicoStatistics };

function StateCard({ state }: { state: StateStatistics }) {
  const { language, locale, t } = useLanguage();
  const { chargerCount, stationCount } = state;
  const name = language === "en" && state.code === "09" ? "Mexico City"
    : language === "en" && state.code === "15" ? "State of Mexico" : state.name;

  return (
    <li className={styles.stateCard}>
      <h3>{name}</h3>
      <p className={styles.stateChargers}>
        <strong>{chargerCount.toLocaleString(locale)}</strong>
        <span>{t(chargerCount === 1 ? "Charger" : "Chargers")}</span>
      </p>
      <p className={styles.stateStations}>{t(stationCount === 1 ? "{0} station" : "{0} stations", stationCount.toLocaleString(locale))}</p>
    </li>
  );
}

function DashboardContent({ data }: { data: MexicoStatistics }) {
  const { locale, t } = useLanguage();

  return (
    <>
      <section className={styles.summary} aria-labelledby="mexico-total">
        <h2 id="mexico-total">{t("Total in Mexico")}</h2>
        <dl className={styles.summaryCounts}>
          <div className={styles.summaryMetric}>
            <dt><Zap aria-hidden size={18} />{t("Chargers")}</dt>
            <dd>{data.chargerCount.toLocaleString(locale)}</dd>
          </div>
          <div className={styles.summaryMetric}>
            <dt><MapPin aria-hidden size={18} />{t("Stations")}</dt>
            <dd>{data.stationCount.toLocaleString(locale)}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.states} aria-labelledby="mexico-states">
        <h2 id="mexico-states">{t("By state")}</h2>
        <ul className={styles.grid} role="list">
          {data.states.map((state) => <StateCard key={state.code} state={state} />)}
        </ul>
      </section>

      <footer className={styles.source}>
        <a href={sourceUrl}>{t("State boundaries from INEGI, Marco Geoestadístico, December 2025")}</a>
      </footer>
    </>
  );
}

export function MexicoDashboard() {
  const { t } = useLanguage();
  const [result, setResult] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchMexicoStatistics(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ kind: "ready", data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ kind: "error" });
    });
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    heading.current?.focus({ preventScroll: true });
    setResult({ kind: "loading" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <div className={styles.page}>
      <PageTitle text={title} />
      <header className={styles.header}>
        <div className={styles.container}>
          <div className={styles.brand}>
            <Image src="/mascot/mascot.png" alt="" width={34} height={34} unoptimized />
            <span>Plugi</span>
          </div>
          <Link href="/" className={styles.back}>
            <ArrowLeft aria-hidden size={17} strokeWidth={2.4} />
            {t("Back to map")}
          </Link>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <h1 ref={heading} tabIndex={-1}>{t(title)}</h1>
          <p>{t("Registered in Plugi")}</p>
        </div>
        {result.kind === "loading" && <Progress label="Loading charging statistics…" />}
        {result.kind === "error" && (
          <div className={styles.error}>
            <ErrorBox>Could not load charging statistics. Try again.</ErrorBox>
            <CapsuleButton tone="tonal" onClick={retry}>{t("Retry")}</CapsuleButton>
          </div>
        )}
        {result.kind === "ready" && <DashboardContent data={result.data} />}
      </main>
    </div>
  );
}
