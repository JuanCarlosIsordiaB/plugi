"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { memo } from "react";
import { StatusIcon } from "@/components/ui/controls";
import { useNow } from "@/hooks/useNow";
import { cx } from "@/lib/cx";
import { availabilityLabel, countsTone, formatCountdown, markerStatus, secondsRemaining, type Estimate, type PinGroup } from "@/lib/stations";
import styles from "./home.module.css";

interface PinLabelProps {
  group: PinGroup;
  selected: boolean;
  includeChargers: boolean;
  receivedAt: number;
  onSelect: (group: PinGroup) => void;
}

/** Port of StationMapView.pinLabel: status glyph tile, caption, optional availability and live countdown. */
export const PinLabel = memo(function PinLabel({ group, selected, includeChargers, receivedAt, onSelect }: PinLabelProps) {
  const { t, language } = useLanguage();
  const status = markerStatus(group.counts);
  const tone = countsTone(group.counts);
  const estimate = group.pins.length === 1 || includeChargers ? group.estimate : undefined;
  const countdown = includeChargers ? "Next in {0}" : status === "available" ? "1 more in {0}" : "1 available in {0}";
  const zooms = group.pins.length > 1 && !includeChargers;
  const opensDetail = group.pins.every((pin) => pin.stationId === group.pins[0].stationId);

  return (
    <div className={styles.pinWrap}>
      <button
        type="button"
        className={cx(styles.pin, styles[`pin-${tone}`], selected && styles.pinSelected)}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(group);
        }}
        aria-label={group.title}
        aria-pressed={selected}
        title={t(zooms ? "Zoom in on these chargers" : opensDetail ? "Show station details" : "Show stations in the list")}
      >
        <span className={styles.pinGlyph} aria-hidden>
          <StatusIcon status={status} size={13} strokeWidth={2.6} />
        </span>
        <span className={styles.pinText}>
          <span className={styles.pinCaption}>{group.caption}</span>
          {includeChargers && group.pins.length > 1 && (
            <span className={styles.pinDetail} aria-hidden>{availabilityLabel(group.counts, language)}</span>
          )}
          {estimate && <PinCountdown estimate={estimate} receivedAt={receivedAt} label={countdown} />}
        </span>
      </button>
      {(!includeChargers || group.pins.length > 1) && <span className={styles.pinTitle} aria-hidden>{group.title}</span>}
    </div>
  );
});

function PinCountdown({ estimate, receivedAt, label }: { estimate: Estimate; receivedAt: number; label: "Next in {0}" | "1 more in {0}" | "1 available in {0}" }) {
  const { t } = useLanguage();
  const now = useNow();
  const seconds = secondsRemaining(estimate, receivedAt, now || receivedAt);
  if (seconds <= 0) return null;
  return <span className={styles.pinCountdown} aria-hidden>{t(label, formatCountdown(seconds))}</span>;
}
