"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CapsuleButton, ErrorBox, Progress } from "@/components/ui/controls";
import { cx } from "@/lib/cx";
import { PageTitle, useLanguage } from "@/lib/i18n/LanguageProvider";
import { stateName } from "@/lib/mexico-states";
import { fetchMexicoStatistics, type MexicoStatistics, type StateStatistics } from "@/lib/mexico-statistics";
import { chargerCount } from "@/lib/stations";
import { MexicoMap } from "./MexicoMap";
import { MexicoPageShell, Totals } from "./MexicoPageShell";
import styles from "./mexico.module.css";

interface StateListProps {
  states: StateStatistics[];
  activeCode: string | null;
  onActive: (code: string | null) => void;
}

function RankedStates({ states, activeCode, onActive }: StateListProps) {
  const { language, locale, t } = useLanguage();
  const max = Math.max(1, ...states.map((state) => state.chargerCount));
  return (
    <section className={styles.section} aria-labelledby="mexico-ranked">
      <h2 id="mexico-ranked">{t("States with stations")}</h2>
      <ol className={styles.ranked} role="list">
        {states.map(({ code, chargerCount: chargers, stationCount }) => (
          <li key={code}>
            <Link
              href={"/mexico/" + code}
              className={cx(styles.rankedRow, activeCode === code && styles.rankedRowActive)}
              onPointerEnter={() => onActive(code)}
              onPointerLeave={() => onActive(null)}
              onFocus={() => onActive(code)}
              onBlur={() => onActive(null)}
            >
              <span className={styles.rankedName}>{stateName(code, language)}</span>
              <span className={styles.bar} style={{ "--share": chargers / max } as CSSProperties} aria-hidden />
              <span className={styles.rankedChargers}>{chargerCount(chargers, language)}</span>
              <span className={styles.rankedStations}>{t(stationCount === 1 ? "{0} station" : "{0} stations", stationCount.toLocaleString(locale))}</span>
              <ChevronRight className={styles.chevron} size={18} strokeWidth={2.2} aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function QuietStates({ states, activeCode, onActive }: StateListProps) {
  const { language, t } = useLanguage();
  return (
    <section className={styles.section} aria-labelledby="mexico-empty">
      <h2 id="mexico-empty">{t("No stations yet")}</h2>
      <ul className={styles.quiet} role="list">
        {states.map(({ code }) => (
          <li key={code}>
            <Link
              href={"/mexico/" + code}
              prefetch={false}
              className={cx(activeCode === code && styles.quietActive)}
              onPointerEnter={() => onActive(code)}
              onPointerLeave={() => onActive(null)}
              onFocus={() => onActive(code)}
              onBlur={() => onActive(null)}
            >
              {stateName(code, language)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

type LoadState = { kind: "loading" | "error" } | { kind: "ready"; data: MexicoStatistics };

export function MexicoDashboard() {
  const { t, locale } = useLanguage();
  const [result, setResult] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchMexicoStatistics(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ kind: "ready", data });
    }).catch(() => {
      // Coming back to this page refreshes it; a failed refresh keeps the figures already shown.
      if (!controller.signal.aborted) setResult((previous) => previous.kind === "ready" ? previous : { kind: "error" });
    });
    return () => {
      controller.abort();
      setActiveCode(null);
    };
  }, [attempt]);

  function retry() {
    heading.current?.focus({ preventScroll: true });
    setResult({ kind: "loading" });
    setAttempt((previous) => previous + 1);
  }

  const data = result.kind === "ready" ? result.data : null;
  const withStations = data?.states.filter((state) => state.stationCount > 0) ?? [];
  const without = (data?.states.filter((state) => state.stationCount === 0) ?? [])
    .sort((a, b) => stateName(a.code, "es").localeCompare(stateName(b.code, "es"), locale));

  return (
    <MexicoPageShell back={{ href: "/", label: "Back to map" }} credit>
      <PageTitle text="Mexico charging stats" />
      <div className={styles.hero}>
        <div className={styles.intro}>
          <h1 ref={heading} tabIndex={-1}>{t("Mexico charging stats")}</h1>
          <Totals counts={data} />
          <p>{data ? t("Registered in Plugi, across {0} of {1} states", withStations.length, data.states.length) : t("Registered in Plugi")}</p>
        </div>
        <MexicoMap states={data?.states ?? null} activeCode={activeCode} onActive={setActiveCode} />
      </div>
      {result.kind === "loading" && <Progress label="Loading charging statistics…" />}
      {result.kind === "error" && (
        <div className={styles.error}>
          <ErrorBox>Could not load charging statistics. Try again.</ErrorBox>
          <CapsuleButton tone="tonal" onClick={retry}>{t("Retry")}</CapsuleButton>
        </div>
      )}
      {withStations.length > 0 && <RankedStates states={withStations} activeCode={activeCode} onActive={setActiveCode} />}
      {without.length > 0 && <QuietStates states={without} activeCode={activeCode} onActive={setActiveCode} />}
    </MexicoPageShell>
  );
}
