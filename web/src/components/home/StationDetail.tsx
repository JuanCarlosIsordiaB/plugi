"use client";

import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Camera, ChevronLeft, Clock, Flag, Heart, RefreshCw } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AddPhotoFlow } from "@/components/photos/AddPhotoFlow";
import { PhotoRing } from "@/components/photos/PhotoRing";
import { StoryViewer } from "@/components/photos/StoryViewer";
import { MapError, Pill, Progress, StatusChip, statusTone } from "@/components/ui/controls";
import { useNow, useWallClock } from "@/hooks/useNow";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { useFavorites } from "@/lib/favorites";
import type { PhotoSubject } from "@/lib/photos";
import { useSession } from "@/lib/session";
import {
  availabilityLabel, chargerCoordinate, connectorShortLabels, markerStatus, totalChargers,
  type Charger, type ChargerCounts, type StationDetail as Detail,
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
  onLoaded: (station: StationReference) => void;
  onBack: () => void;
  onReported: () => void;
}


/** Port of StationDetailView: inline station page with charger map, charger cards and reporting. */
export function StationDetail({ stationId, initial, refreshRevision, onLoaded, onBack, onReported }: StationDetailProps) {
  const { t, language, feedback } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const favorites = useFavorites();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [revision, setRevision] = useState(0);
  const [receivedAt, setReceivedAt] = useState(0);
  const [pinSelection, setPinSelection] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Charger | null>(null);
  const [viewing, setViewing] = useState<PhotoSubject | null>(null);
  const [adding, setAdding] = useState<PhotoSubject | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const hasDetail = detail !== null;

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const loaded = useEffectEvent(({ id, name, address, latitude, longitude }: Detail) => onLoaded({ id, name, address, latitude, longitude }));

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    api<Detail>("stations/" + stationId, { signal: controller.signal })
      .then((result) => {
        setDetail(result);
        loaded(result);
        setError(null);
        setReceivedAt(performance.now());
        const deadline = result.nextStatusChangeAt ? Date.parse(result.nextStatusChangeAt) - Date.parse(result.statusAsOf) : NaN;
        if (Number.isFinite(deadline)) retry = setTimeout(reload, Math.max(1000, deadline) + 150);
      })
      .catch((reason: unknown) => {
        if (isAbort(reason)) return;
        setError(errorFeedback(reason));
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
  const signIn = useCallback(() => router.push("/login?next=" + encodeURIComponent(returnPath)), [router, returnPath]);
  const closeViewer = useCallback(() => setViewing(null), []);
  const closeAdding = useCallback(() => setAdding(null), []);

  function addPhoto(subject: PhotoSubject) {
    if (status !== "signedIn") {
      signIn();
      return;
    }
    setAdding(subject);
  }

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

  const stationPhotoCount = detail?.photoCount ?? 0;
  const name = detail?.name ?? initial?.name ?? "";
  const address = detail?.address ?? initial?.address ?? "";
  const latitude = detail?.latitude ?? initial?.latitude;
  const longitude = detail?.longitude ?? initial?.longitude;

  return (
    <div className={styles.detail}>
      <div className={styles.detailBar}>
        <button type="button" className={styles.detailBack} onClick={onBack}>
          <ChevronLeft size={20} strokeWidth={2.6} aria-hidden />
          {t("Back to station list")}
        </button>
        <span className={styles.spacer} />
        <button type="button" className={styles.detailIcon} onClick={reload} aria-label={t("Refresh chargers")}>
          <RefreshCw size={18} strokeWidth={2.2} aria-hidden />
        </button>
        <button
          type="button"
          className={cx(styles.detailIcon, isFavorite && styles.favoriteOn)}
          onClick={toggleFavorite}
          aria-label={isFavorite ? t("Remove from favorites") : t("Save to favorites")}
          aria-pressed={isFavorite}
        >
          <Heart size={20} strokeWidth={2} fill={isFavorite ? "currentColor" : "none"} aria-hidden />
        </button>
      </div>

      <div className={styles.detailScroll}>
        <div className={styles.detailContent}>
          <div className={styles.heading}>
            <div className={styles.headingTop}>
              <div className={styles.headingText}>
                <h2 ref={title} tabIndex={-1} className={styles.stationName}>{name || t("Station")}</h2>
                {address && <p className={styles.stationAddress}>{address}</p>}
              </div>
              {/* After the focused heading so Tab reaches it; CSS shows it first. */}
              {detail && stationPhotoCount > 0 && (
                <PhotoRing
                  thumbnailUrl={detail.latestPhotoThumbnailUrl ?? null}
                  count={stationPhotoCount}
                  label={detail.name}
                  onOpen={() => setViewing({ chargerId: null, label: detail.name })}
                />
              )}
            </div>
            {detail && <Summary counts={detail.counts} />}
            {detail && (
              <button
                type="button"
                className={cx(styles.photoButton, styles.stationPhotoButton)}
                onClick={() => addPhoto({ chargerId: null, label: detail.name })}
                aria-label={t("Add photo of {0}", detail.name)}
              >
                <Camera size={14} strokeWidth={2.4} aria-hidden />
                {t("Add photo")}
              </button>
            )}
            {favoriteError && <p className={styles.inlineError} role="alert">{feedback(favoriteError)}</p>}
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
              <h3 className={styles.chargersTitle}>{t("Chargers")}</h3>
              {detail && <StatusChip status={markerStatus(detail.counts)} title={availabilityLabel(detail.counts, language)} />}
            </div>
            {detail && <p className={styles.caption}>{t("Status checked")} {dateTimeLabel(detail.statusAsOf, language)}</p>}
          </div>

          {error && <MapError message={error} onRetry={reload} />}
          {detail ? (
            <div className={styles.chargerList}>
              {detail.chargers.length === 0 && <p className={styles.mutedText}>{t("No chargers listed.")}</p>}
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
                  onViewPhotos={() => setViewing({ chargerId: charger.id, label: charger.label })}
                  onAddPhoto={() => addPhoto({ chargerId: charger.id, label: charger.label })}
                />
              ))}
            </div>
          ) : !error ? (
            <Progress label="Loading chargers…" />
          ) : null}
          {detail && (
            <Link href={"/support?station=" + detail.id} className={styles.linkButton}>
              <Flag size={16} strokeWidth={2.2} aria-hidden />
              {t("Report a problem with this station")}
            </Link>
          )}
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
      {viewing && (
        <StoryViewer
          key={"story-" + (viewing.chargerId ?? "station")}
          stationId={stationId}
          subject={viewing}
          onClose={closeViewer}
          onSignIn={signIn}
          onChanged={reload}
        />
      )}
      {adding && (
        <AddPhotoFlow
          key={"add-" + (adding.chargerId ?? "station")}
          stationId={stationId}
          subject={adding}
          onClose={closeAdding}
          onSignIn={signIn}
          onAdded={reload}
        />
      )}
    </div>
  );
}

function Summary({ counts }: { counts: ChargerCounts }) {
  const { t } = useLanguage();
  return (
    <div className={styles.summary}>
      {counts.available > 0 && <Pill tone="available">{t(counts.available === 1 ? "1 available" : "{0} available", counts.available)}</Pill>}
      {counts.occupied > 0 && <Pill tone="occupied">{t(counts.occupied === 1 ? "1 occupied" : "{0} occupied", counts.occupied)}</Pill>}
      {counts.out_of_service > 0 && <Pill tone="failure">{t("Out of service")}</Pill>}
      {counts.unreported > 0 && totalChargers(counts) === counts.unreported && <Pill tone="neutral">{t("No reports")}</Pill>}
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
  onViewPhotos: () => void;
  onAddPhoto: () => void;
}

function ChargerCard({ ref, charger, number, statusAsOf, receivedAt, selected, onReport, onViewPhotos, onAddPhoto }: ChargerCardProps) {
  const { t, language } = useLanguage();
  const tone = statusTone(charger.status);
  const photoCount = charger.photoCount ?? 0;
  return (
    <article ref={ref} className={cx(styles.chargerCard, styles[`accent-${tone}`], selected && styles.chargerCardSelected)}>
      <div className={styles.chargerTop}>
        {photoCount > 0 && (
          <PhotoRing thumbnailUrl={charger.latestPhotoThumbnailUrl ?? null} count={photoCount} label={charger.label} onOpen={onViewPhotos} />
        )}
        {chargerCoordinate(charger) && <span className={styles.pinNumber} aria-label={t("Map pin {0}", number)}>{number}</span>}
        <h4 className={styles.chargerLabel}>{charger.label}</h4>
        <span className={styles.spacer} />
        <StatusChip status={charger.status} title={charger.availableByTimer ? t("Available · estimate ended") : undefined} />
      </div>
      {charger.connectorTypes.length > 0 && (
        <div className={styles.connectors}>
          {connectorShortLabels(charger, language).map((label, index) => <span key={label + index} className={styles.connector}>{label}</span>)}
        </div>
      )}
      {charger.status === "occupied" && charger.occupiedUntil && (
        <OccupiedRemaining until={charger.occupiedUntil} statusAsOf={statusAsOf} receivedAt={receivedAt} />
      )}
      <div className={styles.chargerFooter}>
        {charger.latestReportAt && <ReportedAgo at={charger.latestReportAt} />}
        <span className={styles.spacer} />
        <span className={styles.chargerActions}>
          <button type="button" className={styles.photoButton} onClick={onAddPhoto} aria-label={t("Add photo of {0}", charger.label)}>
            <Camera size={14} strokeWidth={2.4} aria-hidden />
            {t("Add photo")}
          </button>
          <button type="button" className={styles.reportButton} onClick={onReport} aria-label={t("Report status for {0}", charger.label)}>
            {t("Report status")}
          </button>
        </span>
      </div>
    </article>
  );
}

function OccupiedRemaining({ until, statusAsOf, receivedAt }: { until: string; statusAsOf: string; receivedAt: number }) {
  const { t } = useLanguage();
  const now = useNow();
  const elapsed = Math.max(0, ((now || receivedAt) - receivedAt) / 1000);
  const seconds = (Date.parse(until) - Date.parse(statusAsOf)) / 1000 - elapsed;
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const text = t(seconds > 0 ? minutes === 1 ? "About 1 min remaining" : "About {0} min remaining" : "Checking availability…", minutes);
  return (
    <p className={styles.remaining}>
      <Clock size={14} strokeWidth={2.2} aria-hidden />
      <span>{text}</span>
    </p>
  );
}

function ReportedAgo({ at }: { at: string }) {
  const { t } = useLanguage();
  const now = useWallClock();
  if (!now) return null;
  const minutes = Math.max(1, Math.floor((now - Date.parse(at)) / 60_000));
  const label = minutes >= 60 ? t("{0} hr", Math.floor(minutes / 60)) : t("{0} min", minutes);
  return <span className={styles.caption}>{t("Reported {0} ago", label)}</span>;
}
