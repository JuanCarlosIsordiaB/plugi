"use client";

import Link from "next/link";
import { useId, useRef, useState, type PointerEvent } from "react";
import map from "@/data/mexico-map/national.json";
import { cx } from "@/lib/cx";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { stateName } from "@/lib/mexico-states";
import type { StateStatistics } from "@/lib/mexico-statistics";
import { chargerCount } from "@/lib/stations";
import { anchorFor, MapTooltip, type TooltipAnchor } from "./MapTooltip";
import styles from "./mexico.module.css";

// Mexico City, Tlaxcala and Morelos are too small to see or tap at national scale, so the center is enlarged over the Gulf.
const CENTER = { x: 569, y: 453, width: 70, height: 56.4 };
const INSET = { x: 690, y: 34, width: 298, height: 240 };
const CENTER_CODES = new Set(["09", "11", "12", "13", "15", "16", "17", "21", "22", "29", "30"]);
const centerStates = map.states.filter((state) => CENTER_CODES.has(state.code));

const SCALE_STEPS = 4;
const fills = [styles.fill1, styles.fill2, styles.fill3, styles.fill4];

/** Size of each of the four equal color steps, rounded up to a readable number. */
function stepSize(max: number): number {
  const target = Math.max(1, max / SCALE_STEPS);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return ([1, 2, 3, 4, 5, 6, 8, 10].find((factor) => factor * magnitude >= target) ?? 10) * magnitude;
}

interface MexicoMapProps {
  /** Null while statistics load: the map shows without colors. */
  states: StateStatistics[] | null;
  activeCode: string | null;
  onActive: (code: string | null) => void;
}

export function MexicoMap({ states, activeCode, onActive }: MexicoMapProps) {
  const { t, language, locale } = useLanguage();
  const clipId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{ code: string; anchor: TooltipAnchor } | null>(null);
  const byCode = new Map(states?.map((state) => [state.code, state]));
  const step = stepSize(Math.max(0, ...(states ?? []).map((state) => state.chargerCount)));
  const hovered = tooltip && byCode.get(tooltip.code);

  function fillFor(code: string) {
    const count = byCode.get(code)?.chargerCount ?? 0;
    return count === 0 ? styles.fill0 : fills[Math.min(SCALE_STEPS, Math.ceil(count / step)) - 1];
  }

  function enter(code: string, event: PointerEvent<SVGAElement>) {
    if (event.pointerType === "touch" || !frame.current) return;
    setTooltip({ code, anchor: anchorFor(event.currentTarget, frame.current) });
    onActive(code);
  }

  function leave() {
    setTooltip(null);
    onActive(null);
  }

  // The lists below are the keyboard and screen reader path, so these links stay out of the tab order.
  const shapes = (list: typeof map.states) => (
    <>
      {list.map(({ code, path }) => (
        <Link
          key={code}
          href={"/mexico/" + code}
          prefetch={false}
          tabIndex={-1}
          onPointerEnter={(event: PointerEvent<unknown>) => enter(code, event as PointerEvent<SVGAElement>)}
          onPointerLeave={leave}
        >
          <path d={path} className={cx(styles.shape, fillFor(code))} />
        </Link>
      ))}
      {list.filter(({ code }) => code === activeCode).map(({ code, path }) => <path key={code} d={path} className={styles.outline} />)}
    </>
  );

  return (
    <figure className={styles.map}>
      <p className="visually-hidden">{t("Map of Mexico colored by number of chargers per state. The lists on this page show the same data.")}</p>
      <div ref={frame} className={styles.mapFrame}>
        <svg viewBox={`0 0 ${map.width} ${map.height}`} className={styles.mapSvg} aria-hidden>
          {shapes(map.states)}
          <g className={styles.insetLines}>
            <path d={`M${CENTER.x + CENTER.width} ${CENTER.y}L${INSET.x} ${INSET.y + INSET.height}M${CENTER.x + CENTER.width} ${CENTER.y + CENTER.height}L${INSET.x + INSET.width} ${INSET.y + INSET.height}`} />
            <rect {...CENTER} rx={3} />
          </g>
          <rect {...INSET} rx={16} className={styles.insetBack} />
          <clipPath id={clipId}><rect {...INSET} rx={16} /></clipPath>
          <g clipPath={`url(#${clipId})`}>
            <svg {...INSET} viewBox={`${CENTER.x} ${CENTER.y} ${CENTER.width} ${CENTER.height}`}>
              {shapes(centerStates)}
            </svg>
          </g>
          <rect {...INSET} rx={16} className={styles.insetFrame} />
        </svg>
        {tooltip && hovered && (
          <MapTooltip
            anchor={tooltip.anchor}
            title={stateName(hovered.code, language)}
            lines={hovered.stationCount === 0
              ? [t("No stations")]
              : [chargerCount(hovered.chargerCount, language), t(hovered.stationCount === 1 ? "{0} station" : "{0} stations", hovered.stationCount.toLocaleString(locale))]}
          />
        )}
      </div>
      <figcaption className={styles.legend} style={states ? undefined : { visibility: "hidden" }}>
        <span className={styles.legendTitle}>{t("Chargers by state")}</span>
        <span className={styles.legendKeys}>
          <span className={styles.legendKey}><i className={styles.fill0} />0</span>
          {states && fills.map((fill, index) => (
            <span key={fill} className={styles.legendKey}>
              <i className={fill} />
              {step === 1 ? index + 1 : `${(index * step + 1).toLocaleString(locale)}–${((index + 1) * step).toLocaleString(locale)}`}
            </span>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}
