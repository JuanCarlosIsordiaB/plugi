"use client";

import { ChevronLeft, Clock, Heart, RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapError, Pill, Progress, StatusChip, statusTone } from "@/components/ui/controls";
import { useNow, useWallClock } from "@/hooks/useNow";
import { api, errorMessage, isAbort } from "@/lib/client";
import { cx } from "@/lib/cx";
import { useFavorites } from "@/lib/favorites";
import { useSession } from "@/lib/session";
import {
  availabilityLabel, chargerCoordinate, connectorShortLabels, markerStatus, totalChargers,
  STATUS_TITLES, type Charger, type ChargerCounts, type StationDetail as Detail,
} from "@/lib/stations";
import { ChargerMap } from "./ChargerMap";
import { ReportSheet } from "./ReportSheet";
import styles from "./home.module.css";

export interface StationReference {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

interface StationDetailProps {
  stationId: string;
  initial?: StationReference;
  /** Increments when the map's data should refresh (for example after a report). */
  refreshRevision: number;
  onBack: () => void;
  onReported: () => void;
}

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

/** Port of StationDetailView: inline station page with charger map, charger cards and reporting. */
export function StationDetail({ stationId, initial, refreshRevision, onBack, onReported }: StationDetailProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const favorites = useFavorites();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [receivedAt, setReceivedAt] = useState(0);
  const [pinSelection, setPinSelection] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Charger | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const hasDetail = detail !== null;

  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    api<Detail>("stations/" + stationId, { signal: controller.signal })
      .then((result) => {
        setDetail(result);
        setError(null);
        setReceivedAt(performance.now());
        const deadline = result.nextStatusChangeAt ? Date.parse(result.nextStatusChangeAt) - Date.parse(result.statusAsOf) : NaN;
        if (Number.isFinite(deadline)) retry = setTimeout(reload, Math.max(1000, deadline) + 150);
      })
      .catch((reason: unknown) => {
        if (isAbort(reason)) return;
        setError(errorMessage(reason));
        if (hasDetail) retry = setTimeout(reload, 20_000);
      });
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
    // hasDetail only decides whether a failed refresh schedules a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stationId, revision, refreshRevision, reload]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") reload();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  useEffect(() => {
    if (pinSelection) cards.current.get(pinSelection)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [pinSelection]);

  const returnPath = pathname + (searchParams.size ? "?" + searchParams.toString() : "");
  const signIn = () => router.push("/login?next=" + encodeURIComponent(returnPath));

  const isFavorite = favorites.isFavorite(stationId);
  async function toggleFavorite() {
    if (status !== "signedIn") {
      signIn();
      return;
    }
    setFavoriteError(null);
    try {
      await favorites.toggle(stationId);
    } catch {
      setFavoriteError("Could not update favorite. Try again.");
    }
  }

  const name = detail?.name ?? initial?.name ?? "";
  const address = detail?.address ?? initial?.address ?? "";
  const latitude = detail?.latitude ?? initial?.latitude;
  const longitude = detail?.longitude ?? initial?.longitude;

  return (
    <div className={styles.detail}>
      <div className={styles.detailBar}>
        <button type="button" className={styles.detailBack} onClick={onBack}>
          <ChevronLeft size={20} strokeWidth={2.6} aria-hidden />
          Back to station list
        </button>
        <span className={styles.spacer} />
        <button type="button" className={styles.detailIcon} onClick={reload} aria-label="Refresh chargers">
          <RefreshCw size={18} strokeWidth={2.2} aria-hidden />
        </button>
        <button
          type="button"
          className={cx(styles.detailIcon, isFavorite && styles.favoriteOn)}
          onClick={toggleFavorite}
          aria-label={isFavorite ? "Remove from favorites" : "Save to favorites"}
          aria-pressed={isFavorite}
        >
          <Heart size={20} strokeWidth={2} fill={isFavorite ? "currentColor" : "none"} aria-hidden />
        </button>
      </div>

      <div className={styles.detailScroll}>
        <div className={styles.detailContent}>
          <div className={styles.heading}>
            <div className={styles.headingText}>
              <h2 ref={title} tabIndex={-1} className={styles.stationName}>{name || "Station"}</h2>
              {address && <p className={styles.stationAddress}>{address}</p>}
            </div>
            {detail && <Summary counts={detail.counts} />}
            {favoriteError && <p className={styles.inlineError} role="alert">{favoriteError}</p>}
          </div>

          {latitude !== undefined && longitude !== undefined && (
            <ChargerMap
              name={name}
              latitude={latitude}
              longitude={longitude}
              chargers={detail?.chargers ?? null}
              selectedId={pinSelection}
              onSelect={setPinSelection}
            />
          )}

          <div className={styles.chargersHeading}>
            <div className={styles.chargersTitleRow}>
              <h3 className={styles.chargersTitle}>Chargers</h3>
              {detail && <StatusChip status={markerStatus(detail.counts)} title={availabilityLabel(detail.counts)} />}
            </div>
            {detail && <p className={styles.caption}>Status checked {dateTime.format(new Date(detail.statusAsOf))}</p>}
          </div>

          {error && <MapError message={error} onRetry={reload} />}
          {detail ? (
            <div className={styles.chargerList}>
              {detail.chargers.length === 0 && <p className={styles.mutedText}>No chargers listed.</p>}
              {detail.chargers.map((charger, index) => (
                <ChargerCard
                  key={charger.id}
                  ref={(element) => {
                    if (element) cards.current.set(charger.id, element);
                    else cards.current.delete(charger.id);
                  }}
                  charger={charger}
                  number={index + 1}
                  statusAsOf={detail.statusAsOf}
                  receivedAt={receivedAt}
                  selected={pinSelection === charger.id}
                  onReport={() => setReporting(charger)}
                />
              ))}
            </div>
          ) : !error ? (
            <Progress label="Loading chargers…" />
          ) : null}
        </div>
      </div>

      <ReportSheet
        stationId={stationId}
        charger={reporting}
        onClose={() => setReporting(null)}
        onSignIn={signIn}
        onSaved={() => {
          setReporting(null);
          reload();
          onReported();
        }}
      />
    </div>
  );
}

function Summary({ counts }: { counts: ChargerCounts }) {
  return (
    <div className={styles.summary}>
      {counts.available > 0 && <Pill tone="available">{counts.available} available</Pill>}
      {counts.occupied > 0 && <Pill tone="occupied">{counts.occupied} occupied</Pill>}
      {counts.out_of_service > 0 && <Pill tone="failure">Out of service</Pill>}
      {counts.unreported > 0 && totalChargers(counts) === counts.unreported && <Pill tone="neutral">No reports</Pill>}
    </div>
  );
}

interface ChargerCardProps {
  ref: (element: HTMLElement | null) => void;
  charger: Charger;
  number: number;
  statusAsOf: string;
  receivedAt: number;
  selected: boolean;
  onReport: () => void;
}

function ChargerCard({ ref, charger, number, statusAsOf, receivedAt, selected, onReport }: ChargerCardProps) {
  const tone = statusTone(charger.status);
  return (
    <article ref={ref} className={cx(styles.chargerCard, styles[`accent-${tone}`], selected && styles.chargerCardSelected)}>
      <div className={styles.chargerTop}>
        {chargerCoordinate(charger) && <span className={styles.pinNumber} aria-label={`Map pin ${number}`}>{number}</span>}
        <h4 className={styles.chargerLabel}>{charger.label}</h4>
        <span className={styles.spacer} />
        <StatusChip status={charger.status} title={charger.availableByTimer ? "Available · estimate ended" : STATUS_TITLES[charger.status]} />
      </div>
      {charger.connectorTypes.length > 0 && (
        <div className={styles.connectors}>
          {connectorShortLabels(charger).map((label, index) => <span key={label + index} className={styles.connector}>{label}</span>)}
        </div>
      )}
      {charger.status === "occupied" && charger.occupiedUntil && (
        <OccupiedRemaining until={charger.occupiedUntil} statusAsOf={statusAsOf} receivedAt={receivedAt} />
      )}
      <div className={styles.chargerFooter}>
        {charger.latestReportAt && <ReportedAgo at={charger.latestReportAt} />}
        <span className={styles.spacer} />
        <button type="button" className={styles.reportButton} onClick={onReport} aria-label={`Report status for ${charger.label}`}>
          Report status
        </button>
      </div>
    </article>
  );
}

function OccupiedRemaining({ until, statusAsOf, receivedAt }: { until: string; statusAsOf: string; receivedAt: number }) {
  const now = useNow();
  const elapsed = Math.max(0, ((now || receivedAt) - receivedAt) / 1000);
  const seconds = (Date.parse(until) - Date.parse(statusAsOf)) / 1000 - elapsed;
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const text = seconds > 0 ? (minutes === 1 ? "About 1 min remaining" : `About ${minutes} min remaining`) : "Checking availability…";
  return (
    <p className={styles.remaining}>
      <Clock size={14} strokeWidth={2.2} aria-hidden />
      <span>{text}</span>
    </p>
  );
}

function ReportedAgo({ at }: { at: string }) {
  const now = useWallClock();
  if (!now) return null;
  const minutes = Math.max(1, Math.floor((now - Date.parse(at)) / 60_000));
  const label = minutes >= 60 ? `${Math.floor(minutes / 60)} hr` : `${minutes} min`;
  return <span className={styles.caption}>Reported {label} ago</span>;
}
