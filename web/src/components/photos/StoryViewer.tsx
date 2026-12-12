"use client";

import { ChevronLeft, ChevronRight, Ellipsis, Flag, Pause, Play, Trash2, UserX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ChoiceDialog } from "@/components/ui/ChoiceDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui/controls";
import { useReducedMotion } from "@/hooks/useMediaQuery";
import { ApiError, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { cx } from "@/lib/cx";
import {
  blockPhotoAuthor, deletePhoto, listPhotos, PHOTO_PAGE_SIZE, PHOTO_REPORT_REASONS, photoStatusLabel, reportPhoto,
  type Photo, type PhotoReportReason, type PhotoSubject,
} from "@/lib/photos";
import { useSession } from "@/lib/session";
import styles from "./photos.module.css";

interface StoryViewerProps {
  stationId: string;
  subject: PhotoSubject;
  onClose: () => void;
  onSignIn: () => void;
  /** A photo was deleted or an author blocked: refresh the station's photo counts. */
  onChanged: () => void;
}

const STORY_SECONDS = 5;
const HOLD_MS = 220;
const SWIPE_CLOSE_PX = 90;

type Translate = (key: CopyKey, ...values: (string | number)[]) => string;

function dateLabel(value: string, locale: string, t: Translate): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "";
  const date = new Date(time);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(date);
  if (date.toDateString() === today.toDateString()) return t("Today, {0}", clock);
  if (date.toDateString() === yesterday.toDateString()) return t("Yesterday, {0}", clock);
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

type Pending = "report" | "block" | "delete" | null;

/**
 * Full-screen, story-style viewer for the photos of one charger or of the station (newest first): segmented progress, 5 s auto-advance,
 * tap or arrow keys to navigate, hold or Space to pause, swipe down or Escape to close. With reduced motion,
 * photos do not advance on their own; navigation stays manual.
 */
export function StoryViewer({ stationId, subject: { chargerId, label }, onClose, onSignIn, onChanged }: StoryViewerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const reducedMotion = useReducedMotion();
  const { t, feedback, locale } = useLanguage();
  const { status: sessionStatus, session } = useSession();
  // Display hint only; the API checks the role when deleting.
  const isAdmin = session?.user.isAdmin === true;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loadError, setLoadError] = useState<FeedbackMessage | null>(null);
  const [generation, setGeneration] = useState(0);
  const [index, setIndex] = useState(0);
  const [restart, setRestart] = useState(0);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<FeedbackMessage | null>(null);
  const [visible, setVisible] = useState(true);
  const gesture = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | undefined; held: boolean; swiped: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [dragY, setDragY] = useState(0);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Set when the last loaded photo ends while an older page is still loading.
  const advancePending = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    function onVisibility() {
      setVisible(document.visibilityState === "visible");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // First page; a new generation (after blocking an author) reloads from the start.
  useEffect(() => {
    const controller = new AbortController();
    listPhotos(stationId, chargerId, undefined, controller.signal)
      .then((page) => {
        // After blocking an author nothing may be left to show.
        if (generation > 0 && page.length === 0) {
          onClose();
          return;
        }
        setPhotos(page);
        setHasMore(page.length >= PHOTO_PAGE_SIZE);
        setIndex(0);
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorFeedback(reason));
      });
    return () => controller.abort();
    // onClose is only needed after a reload; a changed callback must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stationId, chargerId, generation]);

  const lastId = photos.at(-1)?.id;
  const needMore = hasMore && lastId !== undefined && index >= photos.length - 3;

  // Lazy-load older pages with ?before=<last photo id> as the viewer approaches the end.
  useEffect(() => {
    if (!needMore || !lastId) return;
    const controller = new AbortController();
    listPhotos(stationId, chargerId, lastId, controller.signal)
      .then((page) => {
        setPhotos((list) => [...list, ...page.filter((photo) => !list.some((item) => item.id === photo.id))]);
        setHasMore(page.length >= PHOTO_PAGE_SIZE);
        if (advancePending.current && page.length > 0) setIndex((value) => value + 1);
        advancePending.current = false;
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setHasMore(false);
        advancePending.current = false;
      });
    return () => controller.abort();
  }, [needMore, lastId, stationId, chargerId]);

  const photo = photos[index] as Photo | undefined;
  const ready = !!photo && (photo.imageUrl === null || loadedUrl === photo.imageUrl);
  const paused = held || userPaused || menuOpen || pending !== null || working || !visible || !ready;

  const next = useCallback(() => {
    setMenuOpen(false);
    if (index < photos.length - 1) setIndex(index + 1);
    else if (hasMore) advancePending.current = true;
    else onClose();
  }, [index, photos.length, hasMore, onClose]);

  const previous = useCallback(() => {
    setMenuOpen(false);
    if (index > 0) setIndex(index - 1);
    else setRestart((value) => value + 1);
  }, [index]);

  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.target instanceof HTMLElement && event.target.closest("[role=menu]")) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      next();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      previous();
    } else if (event.key === " " && !(event.target instanceof HTMLButtonElement && !event.target.dataset.zone)) {
      event.preventDefault();
      setUserPaused((value) => !value);
    }
  }

  function onPointerDown(event: ReactPointerEvent) {
    if (event.button !== 0) return;
    const timer = setTimeout(() => {
      if (gesture.current) gesture.current.held = true;
      setHeld(true);
    }, HOLD_MS);
    gesture.current = { x: event.clientX, y: event.clientY, timer, held: false, swiped: false };
  }

  function onPointerMove(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current) return;
    const dy = event.clientY - current.y;
    if (dy > 12 && Math.abs(dy) > Math.abs(event.clientX - current.x)) {
      clearTimeout(current.timer);
      current.swiped = true;
      setHeld(true);
      if (!reducedMotion) setDragY(dy);
    }
  }

  function endGesture(event: ReactPointerEvent) {
    const current = gesture.current;
    gesture.current = null;
    if (!current) return;
    clearTimeout(current.timer);
    setHeld(false);
    setDragY(0);
    suppressClick.current = current.held || current.swiped;
    if (current.swiped && event.clientY - current.y > SWIPE_CLOSE_PX) onClose();
  }

  function zoneClick(action: () => void) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    action();
  }

  async function act(kind: Exclude<Pending, null>, reason?: PhotoReportReason) {
    if (!photo) return;
    setPending(null);
    setWorking(true);
    setNotice(null);
    try {
      if (kind === "report" && reason) {
        await reportPhoto(photo.id, reason);
        setNotice("Thanks. We'll review this photo.");
      } else if (kind === "block") {
        await blockPhotoAuthor(photo.id);
        setNotice("Author blocked. You won't see their photos anymore.");
        setGeneration((value) => value + 1);
        onChanged();
      } else if (kind === "delete") {
        await deletePhoto(stationId, chargerId, photo.id);
        onChanged();
        const remaining = photos.filter((item) => item.id !== photo.id);
        if (remaining.length === 0) {
          onClose();
          return;
        }
        setPhotos(remaining);
        setIndex((value) => Math.min(value, remaining.length - 1));
        setNotice("Photo deleted.");
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSignIn();
        return;
      }
      setNotice(errorFeedback(error));
    } finally {
      setWorking(false);
    }
  }

  function requireSignIn(kind: Exclude<Pending, null>) {
    setMenuOpen(false);
    if (sessionStatus !== "signedIn") {
      onSignIn();
      return;
    }
    setPending(kind);
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const statusLabel = photo ? photoStatusLabel(photo.status) : null;
  const nextPhoto = photos[index + 1];

  return (
    <dialog
      ref={ref}
      className={styles.story}
      aria-label={t("Photos of {0}", label)}
      onCancel={(event) => {
        event.preventDefault();
        if (menuOpen) {
          setMenuOpen(false);
          menuButton.current?.focus();
        } else onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div className={styles.storyFrame} style={dragY ? { transform: `translateY(${dragY}px)`, opacity: Math.max(0.4, 1 - dragY / 400) } : undefined}>
        <div className={styles.storyStage} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endGesture} onPointerCancel={endGesture}>
          {photo?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={photo.id}
              className={styles.storyImage}
              src={photo.imageUrl}
              alt={t("Photo of {0}, {1}", label, dateLabel(photo.createdAt, locale, t))}
              onLoad={() => setLoadedUrl(photo.imageUrl)}
              onError={() => setLoadedUrl(photo.imageUrl)}
              draggable={false}
            />
          ) : photo ? (
            <p className={styles.storyPlaceholder}>{t("This photo is still being processed.")}</p>
          ) : loadError ? (
            <div className={styles.storyPlaceholder} role="alert">
              <p>{feedback(loadError)}</p>
              <button type="button" className={styles.limeButton} onClick={() => setGeneration((value) => value + 1)}>{t("Retry")}</button>
            </div>
          ) : photos.length === 0 && !hasMore ? (
            <p className={styles.storyPlaceholder}>{t("No photos yet.")}</p>
          ) : (
            <div className={styles.storyPlaceholder}><Spinner label={t("Loading photos")} /></div>
          )}
          {!ready && photo?.imageUrl && <div className={styles.storyLoading}><Spinner label={t("Loading photo")} /></div>}
          {nextPhoto?.imageUrl && (
            // Prefetch the next photo so advancing is instant.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={nextPhoto.imageUrl} alt="" hidden />
          )}
          {photo && (
            <>
              <button type="button" data-zone className={styles.zonePrevious} aria-label={t("Previous photo")} onClick={() => zoneClick(previous)}>
                <ChevronLeft size={30} aria-hidden />
              </button>
              <button type="button" data-zone className={styles.zoneNext} aria-label={t("Next photo")} onClick={() => zoneClick(next)}>
                <ChevronRight size={30} aria-hidden />
              </button>
            </>
          )}
        </div>

        <div className={styles.storyTop}>
          <div className={styles.segments} aria-hidden>
            {photos.map((item, position) => (
              <span key={item.id} className={styles.segment}>
                {position < index || (position === index && reducedMotion) ? (
                  <span className={styles.segmentFull} />
                ) : position === index ? (
                  <span
                    key={`${item.id}-${restart}`}
                    className={styles.segmentFill}
                    style={{ animationDuration: `${STORY_SECONDS}s`, animationPlayState: paused ? "paused" : "running" }}
                    onAnimationEnd={next}
                  />
                ) : null}
              </span>
            ))}
          </div>
          <div className={styles.storyHeader}>
            <div className={styles.storyTitle}>
              <strong>{label}</strong>
              {photo && (
                <span>
                  {dateLabel(photo.createdAt, locale, t)}
                  {photo.mine && " · " + t("Your photo")}
                  {statusLabel && <span className={styles.storyBadge}>{t(statusLabel)}</span>}
                </span>
              )}
            </div>
            <span className={styles.storyCount} aria-live="polite">
              {photo ? t("{0} of {1}", index + 1, photos.length + (hasMore ? "+" : "")) : ""}
            </span>
            <button
              type="button"
              className={styles.storyIcon}
              onClick={() => setUserPaused((value) => !value)}
              aria-label={userPaused ? t("Resume") : t("Pause")}
              aria-pressed={userPaused}
              hidden={reducedMotion || !photo}
            >
              {userPaused ? <Play size={20} aria-hidden /> : <Pause size={20} aria-hidden />}
            </button>
            <div className={styles.menuAnchor}>
              <button
                ref={menuButton}
                type="button"
                className={styles.storyIcon}
                onClick={() => setMenuOpen((value) => !value)}
                aria-label={t("More options")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                disabled={!photo || working}
              >
                <Ellipsis size={22} aria-hidden />
              </button>
              {menuOpen && photo && (
                <StoryMenu
                  mine={photo.mine}
                  canDelete={photo.mine || isAdmin}
                  onReport={() => requireSignIn("report")}
                  onBlock={() => requireSignIn("block")}
                  onDelete={() => requireSignIn("delete")}
                  onDismiss={() => {
                    setMenuOpen(false);
                    menuButton.current?.focus();
                  }}
                />
              )}
            </div>
            <button type="button" className={styles.storyIcon} onClick={onClose} aria-label={t("Close photos")} autoFocus>
              <X size={24} aria-hidden />
            </button>
          </div>
        </div>

        {(notice || working) && (
          <p className={styles.storyNotice} role="status">
            {working ? <Spinner /> : null}
            {working ? t("Please wait…") : notice ? feedback(notice) : null}
          </p>
        )}
        {reducedMotion && photo && <p className={styles.storyHint}>{t("Use the arrows or tap the sides to see more photos.")}</p>}
      </div>

      <ChoiceDialog
        open={pending === "report"}
        title={t("Report photo")}
        message={t("Why are you reporting this photo?")}
        choices={PHOTO_REPORT_REASONS.map((choice) => ({ value: choice.value, label: t(choice.label) }))}
        onChoose={(reason) => void act("report", reason)}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending === "block"}
        title={t("Block this author?")}
        message={t("You won't see photos from this person anymore. You can unblock them in Profile and security.")}
        confirmLabel={t("Block")}
        onConfirm={() => void act("block")}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending === "delete"}
        title={t("Delete this photo?")}
        message={t("It will be removed for everyone. This can't be undone.")}
        confirmLabel={t("Delete")}
        onConfirm={() => void act("delete")}
        onCancel={() => setPending(null)}
      />
    </dialog>
  );
}

function StoryMenu({ mine, canDelete, onReport, onBlock, onDelete, onDismiss }: { mine: boolean; canDelete: boolean; onReport: () => void; onBlock: () => void; onDelete: () => void; onDismiss: () => void }) {
  const { t } = useLanguage();
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  function onKeyDown(event: ReactKeyboardEvent) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const position = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(position + step + items.length) % items.length]?.focus();
    } else if (event.key === "Tab") {
      onDismiss();
    }
  }

  return (
    <div ref={menu} className={styles.menu} role="menu" aria-label={t("Photo options")} onKeyDown={onKeyDown}>
      {!mine && (
        <>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={onReport}>
            <Flag size={18} aria-hidden /> {t("Report photo")}
          </button>
          <button type="button" role="menuitem" className={cx(styles.menuItem, styles.menuDestructive)} onClick={onBlock}>
            <UserX size={18} aria-hidden /> {t("Block author")}
          </button>
        </>
      )}
      {canDelete && (
        <button type="button" role="menuitem" className={cx(styles.menuItem, styles.menuDestructive)} onClick={onDelete}>
          <Trash2 size={18} aria-hidden /> {t("Delete photo")}
        </button>
      )}
    </div>
  );
}
