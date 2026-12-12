"use client";

import { ChevronRight, CircleCheck, Flag, ImageOff, Images, MapPin, MapPinPlus, MessageSquareWarning, RefreshCw, Users, Zap, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Progress } from "@/components/ui/controls";
import type { AdminOverview } from "@/lib/admin";
import { cx } from "@/lib/cx";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import styles from "./admin.module.css";
import { LoadError } from "./parts";
import { useAdminResource } from "./useAdminData";

const QUEUES: { key: keyof AdminOverview["pending"]; href: string; label: CopyKey; icon: LucideIcon }[] = [
  { key: "proposals", href: "/admin/proposals", label: "Station proposals", icon: MapPinPlus },
  { key: "complaints", href: "/admin/complaints", label: "Complaints", icon: Flag },
  { key: "messageReports", href: "/admin/complaints?tab=messages", label: "Message reports", icon: MessageSquareWarning },
  { key: "photoReports", href: "/admin/photo-reports", label: "Photo reports", icon: ImageOff },
  { key: "heldPhotos", href: "/admin/photos", label: "Held photos", icon: Images },
];

/** GET /admin/overview. */
export function Overview() {
  const { t, locale } = useLanguage();
  const { data, error, loading, reload } = useAdminResource<AdminOverview>("admin/overview");
  const number = (value: number) => value.toLocaleString(locale);

  if (!data) return error ? <LoadError message={error} onRetry={reload} /> : <Progress label="Loading overview…" />;

  const waiting = QUEUES.reduce((sum, queue) => sum + data.pending[queue.key], 0);
  return (
    <>
      {error && <LoadError message={error} onRetry={reload} />}
      <section className={styles.queues} aria-labelledby="admin-pending" aria-busy={loading}>
        <div className={styles.sectionHead}>
          <h2 id="admin-pending">{t("Pending review")}</h2>
          <button type="button" className={styles.smallButton} onClick={reload} disabled={loading}>
            <RefreshCw size={15} strokeWidth={2.4} aria-hidden />
            {t("Refresh")}
          </button>
        </div>
        <p className={styles.sectionNote} role="status">
          {waiting === 0 ? t("Everything is up to date.") : waiting === 1 ? t("1 item needs review") : t("{0} items need review", number(waiting))}
        </p>
        <ul className={styles.queueGrid}>
          {QUEUES.map(({ key, href, label, icon: Icon }) => {
            const count = data.pending[key];
            return (
              <li key={key}>
                <Link href={href} className={cx(styles.queue, count > 0 && styles.queueOn)}>
                  <span className={styles.queueTop}>
                    <Icon size={20} strokeWidth={2.2} aria-hidden />
                    <ChevronRight size={18} strokeWidth={2.4} className={styles.queueChevron} aria-hidden />
                  </span>
                  <strong>{number(count)}</strong>
                  <span className={styles.queueLabel}>{t(label)}</span>
                  <span className={styles.queueState}>
                    {count > 0 ? t("Needs review") : <><CircleCheck size={14} strokeWidth={2.4} aria-hidden />{t("Up to date")}</>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.totals} aria-labelledby="admin-totals">
        <h2 id="admin-totals">{t("Plugi in numbers")}</h2>
        <dl className={styles.totalsMain}>
          <div><dt><Users size={18} aria-hidden />{t("Users")}</dt><dd>{number(data.users.total)}</dd></div>
          <div><dt><MapPin size={18} aria-hidden />{t("Stations")}</dt><dd>{number(data.stations)}</dd></div>
          <div><dt><Zap size={18} aria-hidden />{t("Chargers")}</dt><dd>{number(data.chargers)}</dd></div>
        </dl>
        <dl className={styles.totalsMore}>
          <div><dt>{t("New users, last 7 days")}</dt><dd>{number(data.users.newLast7Days)}</dd></div>
          <div><dt>{t("Suspended users")}</dt><dd>{number(data.users.suspended)}</dd></div>
          <div><dt>{t("Status reports, last 24 hours")}</dt><dd>{number(data.statusReportsLast24Hours)}</dd></div>
        </dl>
      </section>
    </>
  );
}
