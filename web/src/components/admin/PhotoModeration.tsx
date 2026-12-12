"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Group, GroupButton, GroupRow } from "@/components/ui/Group";
import { Progress } from "@/components/ui/controls";
import { api, ApiError, isAbort, type FeedbackMessage } from "@/lib/client";
import { dateTimeLabel } from "@/lib/i18n/format";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { cx } from "@/lib/cx";
import { deletePhoto, PHOTO_REPORT_REASONS, type Photo, type PhotoStatus } from "@/lib/photos";
import { useAdminAccess } from "./access";
import styles from "./admin.module.css";
import { SectionTabs } from "./parts";

// Response shapes follow docs/api/charger-photos.md: { photos: [Photo + authorLabel + reportCount] } and
// { reports: [{ id, reason, createdAt, photo }] }.

interface AdminPhoto extends Photo {
  authorLabel?: string | null;
  reportCount?: number;
}

interface PhotoReport {
  id: string;
  reason: string;
  createdAt: string;
  photoId?: string;
  photo?: AdminPhoto | null;
}

const STATUS_LABELS: Record<PhotoStatus, CopyKey> = {
  processing: "Processing",
  published: "Published",
  held: "Held",
  blocked: "Blocked",
  hidden: "Hidden",
};

function reasonLabel(reason: string): CopyKey | null {
  return PHOTO_REPORT_REASONS.find((choice) => choice.value === reason)?.label ?? null;
}

function listFrom<T>(body: unknown, key: string): T[] {
  if (Array.isArray(body)) return body as T[];
  if (body && typeof body === "object" && Array.isArray((body as Record<string, unknown>)[key])) {
    return (body as Record<string, T[]>)[key];
  }
  return [];
}

function PhotoTabs({ current }: { current: "photos" | "reports" }) {
  const { t } = useLanguage();
  return (
    <SectionTabs
      label={t("Moderation")}
      items={[
        { href: "/admin/photos", label: "Photos", current: current === "photos" },
        { href: "/admin/photo-reports", label: "Reports", current: current === "reports" },
      ]}
    />
  );
}

function Thumb({ photo }: { photo: AdminPhoto | null | undefined }) {
  const { t } = useLanguage();
  const url = photo?.thumbnailUrl ?? photo?.imageUrl;
  if (!url) return <span className={styles.thumb} aria-hidden />;
  return (
    <a href={photo?.imageUrl ?? url} target="_blank" rel="noreferrer" className={styles.thumbLink} aria-label={t("Open full photo in a new tab")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.thumb} src={url} alt="" loading="lazy" />
    </a>
  );
}

/** Permanently deletes a photo; one that is already gone counts as deleted. */
async function deleteAnyPhoto(photo: AdminPhoto): Promise<void> {
  try {
    await deletePhoto(photo.stationId, photo.chargerId, photo.id);
  } catch (reason) {
    if (!(reason instanceof ApiError && reason.status === 404)) throw reason;
  }
}

const STATUSES: PhotoStatus[] = ["held", "blocked", "hidden", "published"];
type ReviewAction = "publish" | "hide" | "suspend_author";

/** GET /admin/photos with status and reported filters; POST /admin/photos/:id/review. */
export function AdminPhotos() {
  const { t, feedback, language } = useLanguage();
  const { failure } = useAdminAccess();
  const [status, setStatus] = useState<PhotoStatus>("held");
  const [reported, setReported] = useState(false);
  const [photos, setPhotos] = useState<AdminPhoto[] | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [suspend, setSuspend] = useState<AdminPhoto | null>(null);
  const [removing, setRemoving] = useState<AdminPhoto | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ status });
    if (reported) query.set("reported", "true");
    api<unknown>("admin/photos?" + query.toString(), { signal: controller.signal })
      .then((body) => {
        setPhotos(listFrom<AdminPhoto>(body, "photos"));
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) {
          setPhotos(null);
          setError(failure(reason));
        }
      });
    return () => controller.abort();
  }, [status, reported, attempt, failure]);

  async function review(photo: AdminPhoto, action: ReviewAction) {
    setSuspend(null);
    setBusy(photo.id);
    setError(null);
    try {
      await api(`admin/photos/${photo.id}/review`, { method: "POST", body: { action } });
      // Suspension also hides the author's other photos, so the list is reloaded.
      if (action === "suspend_author") setAttempt((value) => value + 1);
      else setPhotos((list) => list?.filter((item) => item.id !== photo.id) ?? null);
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setBusy(null);
    }
  }

  async function remove(photo: AdminPhoto) {
    setRemoving(null);
    setBusy(photo.id);
    setError(null);
    try {
      await deleteAnyPhoto(photo);
      setPhotos((list) => list?.filter((item) => item.id !== photo.id) ?? null);
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PhotoTabs current="photos" />
      <div className={styles.filters}>
        <div className={styles.segmented} role="group" aria-label={t("Photo status")}>
          {STATUSES.map((value) => (
            <button key={value} type="button" className={cx(styles.segment, status === value && styles.segmentOn)} aria-pressed={status === value} onClick={() => setStatus(value)}>
              {t(STATUS_LABELS[value])}
            </button>
          ))}
        </div>
        <label className={styles.toggle}>
          <input type="checkbox" checked={reported} onChange={(event) => setReported(event.target.checked)} />
          {t("Reported only")}
        </label>
      </div>

      {error && (
        <Group>
          <GroupRow><span className={styles.error} role="alert">{feedback(error)}</span></GroupRow>
          <GroupButton onClick={() => setAttempt((value) => value + 1)}>{t("Retry")}</GroupButton>
        </Group>
      )}

      {photos ? (
        photos.length === 0 ? (
          <p className={styles.empty}>{t("No photos match these filters.")}</p>
        ) : (
          <ul className={styles.cards}>
            {photos.map((photo) => (
              <li key={photo.id} className={styles.photoCard} aria-busy={busy === photo.id}>
                <Thumb photo={photo} />
                <div className={styles.cardText}>
                  <strong>{photo.authorLabel ? feedback(photo.authorLabel) : t("Photo author")}</strong>
                  <span>{t(photo.chargerId === null ? "Station" : "Charger")} · {dateTimeLabel(photo.createdAt, language)} · {t(STATUS_LABELS[photo.status])}</span>
                  <span>{photo.reportCount === 1 ? t("1 report") : t("{0} reports", photo.reportCount ?? 0)}</span>
                </div>
                <div className={styles.actions}>
                  {photo.status !== "published" && (
                    <button type="button" onClick={() => void review(photo, "publish")} disabled={busy !== null}>{t("Publish")}</button>
                  )}
                  {photo.status !== "hidden" && (
                    <button type="button" onClick={() => void review(photo, "hide")} disabled={busy !== null}>{t("Hide")}</button>
                  )}
                  <button type="button" className={styles.danger} onClick={() => setSuspend(photo)} disabled={busy !== null}>{t("Suspend author")}</button>
                  <button type="button" className={styles.danger} onClick={() => setRemoving(photo)} disabled={busy !== null}>{t("Delete photo")}</button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : !error ? (
        <Progress label="Loading photos…" />
      ) : null}

      <ConfirmDialog
        open={suspend !== null}
        title={t("Suspend this author?")}
        message={t("They can no longer upload photos, and their published photos are hidden.")}
        confirmLabel={t("Suspend")}
        onConfirm={() => suspend && void review(suspend, "suspend_author")}
        onCancel={() => setSuspend(null)}
      />
      <ConfirmDialog
        open={removing !== null}
        title={t("Delete this photo?")}
        message={t("It will be removed for everyone. This can't be undone.")}
        confirmLabel={t("Delete")}
        onConfirm={() => removing && void remove(removing)}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

type ResolveAction = "dismiss" | "hide" | "suspend_author";

/** GET /admin/photo-reports; POST /admin/photo-reports/:id/resolve. */
export function AdminPhotoReports() {
  const { t, feedback, language } = useLanguage();
  const { failure } = useAdminAccess();
  const [reports, setReports] = useState<PhotoReport[] | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [suspend, setSuspend] = useState<PhotoReport | null>(null);
  const [removing, setRemoving] = useState<AdminPhoto | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<unknown>("admin/photo-reports", { signal: controller.signal })
      .then((body) => {
        setReports(listFrom<PhotoReport>(body, "reports"));
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) {
          setReports(null);
          setError(failure(reason));
        }
      });
    return () => controller.abort();
  }, [attempt, failure]);

  async function resolve(report: PhotoReport, action: ResolveAction) {
    setSuspend(null);
    setBusy(report.id);
    setError(null);
    try {
      await api(`admin/photo-reports/${report.id}/resolve`, { method: "POST", body: { action } });
      if (action === "dismiss") {
        setReports((list) => list?.filter((item) => item.id !== report.id) ?? null);
      } else {
        // Hiding or suspending resolves every open report on the photo (and suspension hides the author's other
        // photos), so reload instead of guessing which reports closed.
        setAttempt((value) => value + 1);
      }
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setBusy(null);
    }
  }

  async function remove(photo: AdminPhoto) {
    setRemoving(null);
    setBusy(photo.id);
    setError(null);
    try {
      await deleteAnyPhoto(photo);
      // Every report on the photo is deleted with it.
      setReports((list) => list?.filter((item) => item.photo?.id !== photo.id) ?? null);
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PhotoTabs current="reports" />
      {error && (
        <Group>
          <GroupRow><span className={styles.error} role="alert">{feedback(error)}</span></GroupRow>
          <GroupButton onClick={() => setAttempt((value) => value + 1)}>{t("Retry")}</GroupButton>
        </Group>
      )}
      {reports ? (
        reports.length === 0 ? (
          <p className={styles.empty}>{t("No open reports.")}</p>
        ) : (
          <ul className={styles.cards}>
            {reports.map((report) => (
              <li key={report.id} className={styles.photoCard} aria-busy={busy === report.id || (busy !== null && busy === report.photo?.id)}>
                <Thumb photo={report.photo} />
                <div className={styles.cardText}>
                  <strong>{t("Reason: {0}", reasonLabel(report.reason) ? t(reasonLabel(report.reason) as CopyKey) : report.reason)}</strong>
                  <span>{t("Reported {0}", dateTimeLabel(report.createdAt, language))}</span>
                  {report.photo && <span>{t(report.photo.chargerId === null ? "Station" : "Charger")} · {report.photo.authorLabel ? feedback(report.photo.authorLabel) : t("Photo author")} · {t(STATUS_LABELS[report.photo.status])}</span>}
                </div>
                <div className={styles.actions}>
                  <button type="button" onClick={() => void resolve(report, "dismiss")} disabled={busy !== null}>{t("Dismiss")}</button>
                  <button type="button" onClick={() => void resolve(report, "hide")} disabled={busy !== null}>{t("Hide photo")}</button>
                  <button type="button" className={styles.danger} onClick={() => setSuspend(report)} disabled={busy !== null}>{t("Suspend author")}</button>
                  {report.photo && (
                    <button type="button" className={styles.danger} onClick={() => setRemoving(report.photo ?? null)} disabled={busy !== null}>{t("Delete photo")}</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : !error ? (
        <Progress label="Loading reports…" />
      ) : null}

      <ConfirmDialog
        open={suspend !== null}
        title={t("Suspend this author?")}
        message={t("They can no longer upload photos, and their published photos are hidden.")}
        confirmLabel={t("Suspend")}
        onConfirm={() => suspend && void resolve(suspend, "suspend_author")}
        onCancel={() => setSuspend(null)}
      />
      <ConfirmDialog
        open={removing !== null}
        title={t("Delete this photo?")}
        message={t("It will be removed for everyone. This can't be undone.")}
        confirmLabel={t("Delete")}
        onConfirm={() => removing && void remove(removing)}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}
