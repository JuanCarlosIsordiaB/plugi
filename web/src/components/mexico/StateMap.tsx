"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { cx } from "@/lib/cx";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { StateOutline } from "@/lib/mexico-states";
import { chargerCount, totalChargers, type Station } from "@/lib/stations";
import { anchorFor, MapTooltip, type TooltipAnchor } from "./MapTooltip";
import styles from "./state.module.css";

interface Dot {
  x: number;
  y: number;
  stations: Station[];
}

const MARGIN = 14;

const radius = (count: number) => count === 1 ? 5.5 : Math.min(20, 8 + Math.sqrt(count) * 1.6);

function overlap(a: Dot, b: Dot) {
  return Math.hypot(a.x - b.x, a.y - b.y) < radius(a.stations.length) + radius(b.stations.length);
}

/** Projects stations onto the outline, merging those that would cover each other into one numbered dot. */
function plotStations(stations: readonly Station[], outline: StateOutline): Dot[] {
  const dots: Dot[] = [];
  for (const station of stations) {
    let dot: Dot = {
      x: (station.longitude - outline.west) * outline.scaleX,
      y: (outline.north - station.latitude) * outline.scaleY,
      stations: [station],
    };
    // Remote islands are not part of the outline.
    if (dot.x < 0 || dot.y < 0 || dot.x > outline.width || dot.y > outline.height) continue;
    for (let index = dots.findIndex((other) => overlap(other, dot)); index >= 0; index = dots.findIndex((other) => overlap(other, dot))) {
      const [other] = dots.splice(index, 1);
      const merged = [...other.stations, ...dot.stations];
      const weight = dot.stations.length / merged.length;
      dot = { x: other.x + (dot.x - other.x) * weight, y: other.y + (dot.y - other.y) * weight, stations: merged };
    }
    dots.push(dot);
  }
  return dots;
}

interface StateMapProps {
  name: string;
  outline: StateOutline;
  stations: Station[];
  activeIds: ReadonlySet<string>;
  onActive: (ids: string[]) => void;
}

export function StateMap({ name, outline, stations, activeIds, onActive }: StateMapProps) {
  const { t, language } = useLanguage();
  const frame = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{ dot: Dot; anchor: TooltipAnchor } | null>(null);
  const dots = useMemo(() => plotStations(stations, outline), [stations, outline]);

  function enter(dot: Dot, event: PointerEvent<SVGElement>) {
    if (event.pointerType === "touch" || !frame.current) return;
    setTooltip({ dot, anchor: anchorFor(event.currentTarget, frame.current) });
    onActive(dot.stations.map((station) => station.id));
  }

  function leave() {
    setTooltip(null);
    onActive([]);
  }

  return (
    <div className={styles.map} role="img" aria-label={t("Map of {0} with the location of its stations", name)}>
      <div ref={frame} className={styles.mapFrame} style={{ "--ratio": (outline.width + MARGIN * 2) / (outline.height + MARGIN * 2) } as CSSProperties}>
        <svg viewBox={`${-MARGIN} ${-MARGIN} ${outline.width + MARGIN * 2} ${outline.height + MARGIN * 2}`} aria-hidden>
          <path d={outline.path} className={styles.outline} />
          {dots.map((dot) => {
            const count = dot.stations.length;
            const active = dot.stations.some((station) => activeIds.has(station.id));
            const mark = (
              <g
                key={dot.stations[0].id}
                className={cx(styles.dot, active && styles.dotActive)}
                transform={`translate(${dot.x.toFixed(1)} ${dot.y.toFixed(1)})`}
                onPointerEnter={(event) => enter(dot, event)}
                onPointerLeave={leave}
              >
                <circle r={Math.max(12, radius(count))} className={styles.dotTarget} />
                <circle r={radius(count)} className={styles.dotMark} />
                {count > 1 && <text dy="0.35em">{count}</text>}
              </g>
            );
            // The list is the keyboard path, so dot links stay out of the tab order.
            return count > 1 ? mark : <Link key={dot.stations[0].id} href={"/?station=" + dot.stations[0].id} prefetch={false} tabIndex={-1}>{mark}</Link>;
          })}
        </svg>
        {tooltip && (
          <MapTooltip
            anchor={tooltip.anchor}
            title={tooltip.dot.stations.length === 1 ? tooltip.dot.stations[0].name : t("{0} stations", tooltip.dot.stations.length)}
            lines={[chargerCount(tooltip.dot.stations.reduce((sum, station) => sum + totalChargers(station.counts), 0), language)]}
          />
        )}
      </div>
    </div>
  );
}
