"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import styles from "./photos.module.css";

interface PhotoRingProps {
  thumbnailUrl: string | null;
  count: number;
  chargerLabel: string;
  onOpen: () => void;
}

/** Latest charger photo inside a lime → green story ring with the photo count. */
export function PhotoRing({ thumbnailUrl, count, chargerLabel, onOpen }: PhotoRingProps) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={styles.ring}
      onClick={onOpen}
      aria-label={count === 1 ? t("View 1 photo of {0}", chargerLabel) : t("View {0} photos of {1}", count, chargerLabel)}
    >
      <span className={styles.ringInner}>
        {thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={styles.ringPlaceholder} />
        )}
      </span>
      <span className={styles.ringCount} aria-hidden>{count > 99 ? "99+" : count}</span>
    </button>
  );
}
