import type { CSSProperties } from "react";
import styles from "./mexico.module.css";

export interface TooltipAnchor {
  /** Horizontal center and vertical edge of the hovered shape, as fractions of the map. */
  x: number;
  y: number;
  below: boolean;
}

/** Anchors a tooltip above a shape, or below it when the shape is near the top of the map. */
export function anchorFor(shape: Element, container: Element): TooltipAnchor {
  const box = shape.getBoundingClientRect();
  const frame = container.getBoundingClientRect();
  const below = box.top - frame.top < 76;
  return {
    x: Math.min(1, Math.max(0, (box.left + box.width / 2 - frame.left) / frame.width)),
    y: ((below ? box.bottom : box.top) - frame.top) / frame.height,
    below,
  };
}

/** Pointer-only complement to the lists, which hold the same values. */
export function MapTooltip({ anchor, title, lines }: { anchor: TooltipAnchor; title: string; lines: string[] }) {
  return (
    <div
      aria-hidden
      className={styles.tooltip}
      style={{ "--x": anchor.x, "--y": anchor.y, "--shift": anchor.below ? "8px" : "calc(-100% - 8px)" } as CSSProperties}
    >
      <strong>{title}</strong>
      {lines.map((line) => <span key={line}>{line}</span>)}
    </div>
  );
}
