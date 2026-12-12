"use client";

import { ExternalLink, MapPin, SearchX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, Panel, Pill, Progress } from "@/components/ui/controls";
import { webUrl, type AdminStation } from "@/lib/admin";
import { cx } from "@/lib/cx";
import { dateTimeLabel } from "@/lib/i18n/format";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { chargerCount, STATUS_TITLES, type ChargerStatus, type Tone } from "@/lib/stations";
import styles from "./admin.module.css";
import { Fact, LoadError, LoadMore, SearchField } from "./parts";
import { useAdminPages } from "./useAdminData";

const STATUSES: { status: ChargerStatus; tone: Tone }[] = [
  { status: "available", tone: "available" },
  { status: "occupied", tone: "occupied" },
  { status: "out_of_service", tone: "failure" },
  { status: "unreported", tone: "neutral" },
];

const ACCESS: Record<AdminStation["accessType"], CopyKey> = {
  public: "Public access",
  private: "Private access",
  restricted: "Restricted access",
  unknown: "Access unknown",
};

const PRICING: Record<AdminStation["pricingType"], CopyKey> = {
  free: "Free charging",
  paid: "Paid charging",
  mixed: "Free and paid charging",
  unknown: "Pricing unknown",
};

/** GET /admin/stations with search and cursor pages. */
export function AdminStations() {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const pages = useAdminPages<AdminStation>("admin/stations" + (query ? "?q=" + encodeURIComponent(query) : ""), "stations");
  const { items, previous } = pages;
  const shown = items ?? previous;

  return (
    <>
      <SearchField label={t("Search by name or address")} onSearch={setQuery} />
      <p className="visually-hidden" role="status">{items ? items.length === 1 ? t("1 result shown") : t("{0} results shown", items.length) : ""}</p>
      {shown && shown.length > 0 && (
        <ul className={cx(styles.cardGrid, !items && styles.stale)} aria-busy={!items}>
          {shown.map((station) => <StationCard key={station.id} station={station} />)}
        </ul>
      )}
      {items && items.length === 0 && (
        <Panel><EmptyState icon={<SearchX size={24} strokeWidth={2.2} />} title={t("No stations found")} message={query ? t("Try another name or address.") : undefined} /></Panel>
      )}
      {pages.error ? <LoadError message={pages.error} onRetry={pages.retry} /> : !shown && <Progress label="Loading stations…" />}
      {!pages.error && <LoadMore cursor={pages.cursor} loading={pages.loadingMore} onLoad={() => void pages.loadMore()} />}
    </>
  );
}

function StationCard({ station }: { station: AdminStation }) {
  const { t, language } = useLanguage();
  return (
    <li className={styles.card}>
      <div className={styles.cardHead}>
        <h2>{station.name}</h2>
        <p>{station.address}</p>
      </div>
      <span className={styles.badges}>
        {STATUSES.filter(({ status }) => station.counts[status] > 0).map(({ status, tone }) => (
          <Pill key={status} tone={tone}>{t(STATUS_TITLES[status])}: {station.counts[status]}</Pill>
        ))}
        {station.chargerCount === 0 && <Pill tone="neutral">{t("No chargers")}</Pill>}
      </span>
      <dl className={styles.facts}>
        <Fact label={t("Details")}>{chargerCount(station.chargerCount, language)} · {t(ACCESS[station.accessType])} · {t(PRICING[station.pricingType])}</Fact>
        <Fact label={t("Last report")}>{station.latestReportAt ? dateTimeLabel(station.latestReportAt, language) : t("No reports")}</Fact>
        <Fact label={t("Open complaints")}>{station.openComplaints > 0 ? <Link href="/admin/complaints">{station.openComplaints}</Link> : 0}</Fact>
        <Fact label={t("Sources")}>
          {station.sources.length === 0 ? t("None") : (
            <span className={styles.sources}>
              {station.sources.map((source) => {
                const href = webUrl(source.sourceUrl);
                const key = source.provider + source.sourceUrl;
                return href ? (
                  <a key={key} href={href} target="_blank" rel="noopener noreferrer" aria-label={t("{0}, opens in a new tab", source.provider)}>
                    {source.provider}<ExternalLink size={13} strokeWidth={2.4} aria-hidden />
                  </a>
                ) : <span key={key}>{source.provider}</span>;
              })}
            </span>
          )}
        </Fact>
      </dl>
      <div className={styles.actions}>
        <Link href={"/?station=" + station.id} className={styles.action} aria-label={t("View {0} on the map", station.name)}>
          <MapPin size={15} strokeWidth={2.4} aria-hidden />
          {t("View on map")}
        </Link>
      </div>
    </li>
  );
}
