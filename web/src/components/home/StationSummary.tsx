"use client";

import { Heart } from "lucide-react";
import { toneClass } from "@/components/ui/controls";
import type { Position } from "@/hooks/useGeolocation";
import { cx } from "@/lib/cx";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { availabilityLabel, chargerCount, countsTone, distanceMeters, formatDistance, totalChargers, type Station } from "@/lib/stations";
import styles from "./home.module.css";

interface StationSummaryProps {
  station: Station;
  position?: Position | null;
  favorite: boolean;
}

/** Contents of a station row (name, address, chargers, availability) for the button or link that opens it. */
export function StationSummary({ station, position, favorite }: StationSummaryProps) {
  const { t, language } = useLanguage();
  return (
    <>
      <span className={styles.resultMain}>
        <span className={styles.resultName}>{station.name}</span>
        <span className={styles.resultMeta}>{station.address}</span>
        <span className={styles.resultMeta}>{chargerCount(totalChargers(station.counts), language)}</span>
      </span>
      <span className={styles.resultSide}>
        <span className={cx(styles.statusPill, toneClass(countsTone(station.counts)))}>{availabilityLabel(station.counts, language)}</span>
        {position && (
          <span className={styles.resultDistance}>
            {formatDistance(distanceMeters(position, station), language)}
          </span>
        )}
        {favorite && (
          <Heart size={18} className={styles.resultHeart} fill="currentColor" strokeWidth={0} aria-label={t("Saved station")} />
        )}
      </span>
    </>
  );
}
