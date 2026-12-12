"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ChevronDown, ChevronUp, PanelLeftClose, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { cx } from "@/lib/cx";
import styles from "./home.module.css";

export type Detent = 0 | 1 | 2;
export const DETENT_TITLES = ["Collapsed", "Half open", "Expanded"] as const;

interface StationDrawerProps {
  /** "sheet" is the iPhone bottom drawer; "side" is the desktop side panel. */
  mode: "sheet" | "side";
  /** Drawer heights for each detent (sheet mode only). */
  heights: readonly [number, number, number];
  detent: Detent;
  onDetent: (detent: Detent) => void;
  onGripHeight: (height: number) => void;
  title: string;
  count: number | null;
  onRefresh: () => void;
  reduceMotion: boolean;
  /** Side mode only: hides the desktop panel; the button is labelled as controlling panelId. */
  onHide?: () => void;
  panelId?: string;
  hideButtonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

interface DragState {
  pointerId: number;
  startY: number;
  active: boolean;
  samples: { y: number; t: number }[];
}

/** Port of StationMapView.stationDrawer: grip, title with count badge, three detents and momentum drag. */
export function StationDrawer(props: StationDrawerProps) {
  const { t, locale } = useLanguage();
  const { mode, heights, detent, onDetent, onGripHeight, title, count, onRefresh, reduceMotion, onHide, panelId, hideButtonRef, children } = props;
  const header = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const [offset, setOffset] = useState<number | null>(null);
  const side = mode === "side";

  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const observer = new ResizeObserver(() => onGripHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [onGripHeight]);

  const [grip, , expanded] = heights;
  const clamp = (value: number) => Math.min(expanded, Math.max(grip, value));
  const height = clamp(heights[detent] - (offset ?? 0));
  const showsResults = side || detent !== 0 || height > grip + 1;

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (side || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag.current = { pointerId: event.pointerId, startY: event.clientY, active: false, samples: [{ y: event.clientY, t: event.timeStamp }] };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const translation = event.clientY - state.startY;
    if (!state.active) {
      if (Math.abs(translation) < 8) return;
      state.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    state.samples.push({ y: event.clientY, t: event.timeStamp });
    if (state.samples.length > 6) state.samples.shift();
    setOffset(translation);
  }

  function finish(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const state = drag.current;
    drag.current = null;
    if (!state || !state.active) return;
    const translation = event.clientY - state.startY;
    const first = state.samples[0];
    const last = state.samples[state.samples.length - 1];
    const elapsed = Math.max(1, last.t - first.t);
    const velocity = cancelled ? 0 : (last.y - first.y) / elapsed;
    // Like SwiftUI's predicted end translation, with the same ±110 point clamp.
    const momentum = Math.max(-110, Math.min(110, velocity * 250));
    const projected = clamp(heights[detent] - translation) - momentum;
    let nearest: Detent = 0;
    for (const candidate of [0, 1, 2] as const) {
      if (Math.abs(heights[candidate] - projected) < Math.abs(heights[nearest] - projected)) nearest = candidate;
    }
    setOffset(null);
    onDetent(nearest);
  }

  const style = side ? undefined : {
    height,
    transition: offset !== null || reduceMotion ? "none" : "height 0.25s cubic-bezier(0.25, 0.1, 0.25, 1)",
  };

  return (
    <section id={panelId} className={cx(styles.drawer, side && styles.drawerSide)} style={style} aria-label={t("Stations")}>
      <div
        ref={header}
        className={styles.drawerHeader}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finish(event, false)}
        onPointerCancel={(event) => finish(event, true)}
      >
        {!side && <span className={cx(styles.grip, offset !== null && styles.gripActive)} aria-hidden />}
        <div className={styles.drawerHeaderRow}>
          <h2 className={styles.drawerTitle} aria-live="polite">
            <span className={styles.drawerTitleText}>{title}</span>
            {count !== null && <span className={styles.countBadge} aria-label={t(count === 1 ? "{0} station" : "{0} stations", count)}>{count.toLocaleString(locale)}</span>}
            {!side && <span className="visually-hidden">, {t(DETENT_TITLES[detent])}</span>}
          </h2>
          <div className={styles.drawerActions}>
            {!side && detent === 0 ? (
              <button type="button" className={styles.showList} onClick={() => onDetent(1)} aria-label={t("Show station list")}>
                <span><ChevronUp size={16} strokeWidth={2.6} aria-hidden />{t("Show list")}</span>
              </button>
            ) : (
              <>
                <DrawerButton label={t("Refresh stations")} onClick={onRefresh}><RefreshCw size={14} strokeWidth={2.6} /></DrawerButton>
                {!side && (
                  <DrawerButton label={detent === 1 ? t("Hide station list") : t("Reduce station list height")} onClick={() => onDetent((detent - 1) as Detent)}>
                    <ChevronDown size={16} strokeWidth={2.6} />
                  </DrawerButton>
                )}
                {!side && detent === 1 && (
                  <DrawerButton label={t("Expand station list")} onClick={() => onDetent(2)}><ChevronUp size={16} strokeWidth={2.6} /></DrawerButton>
                )}
                {side && onHide && (
                  <DrawerButton ref={hideButtonRef} label={t("Hide station list")} onClick={onHide} expanded controls={panelId}>
                    <PanelLeftClose size={16} strokeWidth={2.4} />
                  </DrawerButton>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <div className={styles.drawerResults} inert={!showsResults || offset !== null} aria-hidden={!showsResults}>
        {children}
      </div>
    </section>
  );
}

interface DrawerButtonProps {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  onClick: () => void;
  expanded?: boolean;
  controls?: string;
  children: ReactNode;
}

function DrawerButton({ ref, label, onClick, expanded, controls, children }: DrawerButtonProps) {
  return (
    <button ref={ref} type="button" className={styles.drawerButton} onClick={onClick} aria-label={label} aria-expanded={expanded} aria-controls={controls}>
      <span aria-hidden>{children}</span>
    </button>
  );
}
