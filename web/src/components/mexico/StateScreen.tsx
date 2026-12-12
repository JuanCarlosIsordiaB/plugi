"use client";

import { CirclePlus, MapPinPlus, Search, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { StationSummary } from "@/components/home/StationSummary";
import homeStyles from "@/components/home/home.module.css";
import { CapsuleButton, EmptyState, ErrorBox, Progress, uiStyles } from "@/components/ui/controls";
import { cx } from "@/lib/cx";
import { useFavorites } from "@/lib/favorites";
import { PageTitle, useLanguage } from "@/lib/i18n/LanguageProvider";
import { stateName, type StateOutline } from "@/lib/mexico-states";
import { fetchStateStations, type StateStations } from "@/lib/mexico-statistics";
import { nextRefreshDelay, searchStations, type Station } from "@/lib/stations";
import { MexicoPageShell, Totals } from "./MexicoPageShell";
import { StateMap } from "./StateMap";
import styles from "./state.module.css";

const SEARCH_THRESHOLD = 8;
const NO_STATIONS: Station[] = [];

function StationSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useLanguage();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <form role="search" className={styles.search} onSubmit={(event) => { event.preventDefault(); input.current?.blur(); }}>
      <Search size={18} strokeWidth={2.2} aria-hidden />
      <label htmlFor={id} className="visually-hidden">{t("Station name or address")}</label>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={t("Station name or address")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button type="button" aria-label={t("Clear search")} onClick={() => { onChange(""); input.current?.focus(); }}>
          <X size={17} strokeWidth={2.4} aria-hidden />
        </button>
      )}
    </form>
  );
}

/** The stations of one state: outline with dots, totals, and a searchable list that opens each station on the map. */
export function StateScreen({ code, outline }: { code: string; outline: StateOutline }) {
  const { t, language } = useLanguage();
  const favorites = useFavorites();
  const [data, setData] = useState<StateStations | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [activeIds, setActiveIds] = useState<ReadonlySet<string>>(new Set());
  const heading = useRef<HTMLHeadingElement>(null);
  const name = stateName(code, language);

  useEffect(() => {
    const controller = new AbortController();
    let refresh: ReturnType<typeof setTimeout> | undefined;
    fetchStateStations(code, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setData(result);
      setFailed(false);
      const delay = nextRefreshDelay(result.stations);
      if (delay !== undefined) refresh = setTimeout(() => setAttempt((previous) => previous + 1), delay * 1000 + 150);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      clearTimeout(refresh);
      setActiveIds(new Set());
    };
  }, [code, attempt]);

  function retry() {
    heading.current?.focus({ preventScroll: true });
    setFailed(false);
    setAttempt((previous) => previous + 1);
  }

  const setActive = useCallback((ids: string[]) => setActiveIds(new Set(ids)), []);
  const stations = data?.stations ?? NO_STATIONS;
  const listed = useMemo(() => searchStations(stations, search), [stations, search]);
  const searching = search.trim().length > 0;

  return (
    <MexicoPageShell back={{ href: "/mexico", label: "All states" }} credit>
      <PageTitle text="{0}: charging stations" values={[name]} />
      <div className={styles.layout}>
        <div className={styles.intro}>
          <h1 ref={heading} tabIndex={-1}>{name}</h1>
          <Totals counts={data} />
        </div>
        <StateMap name={name} outline={outline} stations={listed} activeIds={activeIds} onActive={setActive} />

        <section className={styles.stations} aria-label={t("Stations")}>
          {data === null ? (
            failed ? (
              <div className={styles.error}>
                <ErrorBox>Could not load this state&apos;s stations. Try again.</ErrorBox>
                <CapsuleButton tone="tonal" onClick={retry}>{t("Retry")}</CapsuleButton>
              </div>
            ) : <Progress label="Loading stations…" />
          ) : stations.length === 0 ? (
            <EmptyState
              icon={<MapPinPlus size={24} strokeWidth={2.2} />}
              title={t("There are no stations in this state yet")}
              message={t("Do you know one? Propose it and we'll review it before adding it to the map.")}
              action={<Link href="/proposals/new" className={uiStyles.primary}>{t("Propose a station")}</Link>}
            />
          ) : (
            <>
              {stations.length > SEARCH_THRESHOLD && <StationSearch value={search} onChange={setSearch} />}
              <p className={searching && listed.length > 0 ? styles.matches : "visually-hidden"} role="status">
                {searching ? t("{0} of {1} stations", listed.length, stations.length) : ""}
              </p>
              {listed.length === 0 ? (
                <EmptyState
                  icon={<Search size={24} strokeWidth={2.2} />}
                  title={t("No matching stations")}
                  message={t("Try a different station name or address.")}
                  action={<CapsuleButton tone="tonal" onClick={() => setSearch("")}>{t("Clear search")}</CapsuleButton>}
                />
              ) : (
                <ul className={cx(homeStyles.resultList, styles.list)} role="list">
                  {listed.map((station) => (
                    <li key={station.id}>
                      <Link
                        href={"/?station=" + station.id}
                        className={cx(homeStyles.resultRow, styles.row, activeIds.has(station.id) && styles.rowActive)}
                        onPointerEnter={() => setActive([station.id])}
                        onPointerLeave={() => setActive([])}
                        onFocus={() => setActive([station.id])}
                        onBlur={() => setActive([])}
                      >
                        <StationSummary station={station} favorite={favorites.isFavorite(station.id)} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/proposals/new" className={homeStyles.linkButton}>
                <CirclePlus size={18} strokeWidth={2.2} aria-hidden />
                {t("Propose a station")}
              </Link>
            </>
          )}
        </section>
      </div>
    </MexicoPageShell>
  );
}
