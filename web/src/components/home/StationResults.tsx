"use client";

import type { FeedbackMessage } from "@/lib/client";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { CirclePlus, Heart } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { MapError, Progress, toneClass } from "@/components/ui/controls";
import { cx } from "@/lib/cx";
import type { Position } from "@/hooks/useGeolocation";
import { availabilityLabel, chargerCount, countsTone, distanceMeters, formatDistance, STATION_LIMIT, totalChargers, type Station } from "@/lib/stations";
import styles from "./home.module.css";

interface StationResultsProps {
  stations: Station[] | null;
  listed: Station[];
  error: FeedbackMessage | null;
  grouped: boolean;
  selectedId: string | null;
  /** Increments when a map selection should scroll the list. */
  scrollRequest: number;
  position: Position | null;
  hasFilters: boolean;
  favoritesOnlyEmpty: boolean;
  isFavorite: (id: string) => boolean;
  onShowAll: () => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onOpen: (station: Station) => void;
}

/** Port of StationMapView.stationResults. */
export function StationResults(props: StationResultsProps) {
  const { t, language } = useLanguage();
  const { stations, listed, error, grouped, selectedId, scrollRequest, position, hasFilters, favoritesOnlyEmpty, isFavorite, onShowAll, onClearFilters, onRetry, onOpen } = props;
  const rows = useRef(new Map<string, HTMLElement>());
  const firstId = listed[0]?.id;

  useEffect(() => {
    if (scrollRequest === 0) return;
    const target = (selectedId ? rows.current.get(selectedId) : undefined) ?? (firstId ? rows.current.get(firstId) : undefined);
    target?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [scrollRequest, selectedId, firstId]);

  return (
    <div className={styles.results}>
      {grouped && (
        <button type="button" className={styles.linkButton} onClick={onShowAll}>{t("Show all stations")}</button>
      )}
      {position && <p className={styles.footnote}>{t("Nearest to your location first")}</p>}
      {error ? (
        <MapError message={error} onRetry={onRetry} />
      ) : stations === null ? (
        <Progress label="Loading stations…" />
      ) : listed.length === 0 ? (
        <div className={styles.empty}>
          <Image src="/mascot/station-search.png" alt="" width={56} height={56} unoptimized />
          <h3 className={styles.emptyTitle}>{hasFilters ? t("No matching stations") : t("No stations in this area")}</h3>
          <p className={styles.emptyText}>
            {hasFilters
              ? favoritesOnlyEmpty ? t("You haven't saved any stations yet.") : t("Try a different station name or address, or clear the filters.")
              : t("Zoom out or move the map to explore another area.")}
          </p>
          {hasFilters && <button type="button" className={styles.linkButton} onClick={onClearFilters}>{t("Clear filters")}</button>}
        </div>
      ) : null}

      {listed.length > 0 && (
        <ul className={styles.resultList}>
          {listed.map((station) => {
            const selected = station.id === selectedId;
            const total = totalChargers(station.counts);
            const tone = countsTone(station.counts);
            return (
              <li
                key={station.id}
                ref={(element) => {
                  if (element) rows.current.set(station.id, element);
                  else rows.current.delete(station.id);
                }}
              >
                <button
                  type="button"
                  className={cx(styles.resultRow, selected && styles.resultRowSelected)}
                  onClick={() => onOpen(station)}
                  aria-current={selected || undefined}
                >
                  <span className={styles.resultMain}>
                    <span className={styles.resultName}>{station.name}</span>
                    <span className={styles.resultMeta}>{station.address}</span>
                    <span className={styles.resultMeta}>{chargerCount(total, language)}</span>
                  </span>
                  <span className={styles.resultSide}>
                    <span className={cx(styles.statusPill, toneClass(tone))}>{availabilityLabel(station.counts, language)}</span>
                    {position && (
                      <span className={styles.resultDistance}>
                        {formatDistance(distanceMeters(position, station), language)}
                      </span>
                    )}
                    {isFavorite(station.id) && (
                      <Heart size={18} className={styles.resultHeart} fill="currentColor" strokeWidth={0} aria-label={t("Saved station")} />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {stations?.length === STATION_LIMIT && (
        <p className={styles.footnote}>{t("Showing up to {0} stations. Zoom in to narrow the area.", STATION_LIMIT)}</p>
      )}
      <Link href="/proposals/new?from=map" className={styles.linkButton}>
        <CirclePlus size={18} strokeWidth={2.2} aria-hidden />
        {t("Propose a station")}
      </Link>
    </div>
  );
}
