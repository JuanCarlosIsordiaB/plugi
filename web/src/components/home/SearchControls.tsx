"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Circle, CircleCheck, Heart, ListFilter, LocateFixed, Search } from "lucide-react";
import { useId, useRef } from "react";
import { cx } from "@/lib/cx";
import styles from "./home.module.css";

interface SearchControlsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: string;
  onSearch: (value: string) => void;
  onSubmit: () => void;
  availableOnly: boolean;
  onAvailableOnly: () => void;
  favoritesOnly: boolean;
  onFavoritesOnly: () => void;
  locating: boolean;
  locationMessage: string | null;
  onLocate: () => void;
}

/** Search pill and filter panel from StationMapView.searchControls. */
export function SearchControls(props: SearchControlsProps) {
  const { t, feedback } = useLanguage();
  const { open, onOpenChange, search, onSearch, onSubmit, availableOnly, onAvailableOnly, favoritesOnly, onFavoritesOnly, locating, locationMessage, onLocate } = props;
  const panelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const activeFilters = availableOnly || favoritesOnly || search.trim().length > 0;

  return (
    <div className={cx(styles.search, open && styles.searchOpen)}>
      <button
        type="button"
        className={styles.searchPill}
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-controls={panelId}
      >
        <Search size={16} strokeWidth={2.8} aria-hidden />
        <span>{activeFilters ? t("Search & filters") : t("Search stations")}</span>
        {activeFilters && <ListFilter size={17} strokeWidth={2.4} className={styles.searchActive} aria-label={t("Filters active")} />}
      </button>

      {open && (
        <div className={styles.filterPanel} id={panelId}>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              input.current?.blur();
              onSubmit();
            }}
          >
            <label className="visually-hidden" htmlFor={panelId + "-input"}>{t("Station name or address")}</label>
            <input
              ref={input}
              id={panelId + "-input"}
              className={styles.filterInput}
              type="search"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder={t("Station name or address")}
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") onOpenChange(false);
              }}
              aria-describedby={panelId + "-hint"}
            />
            <span id={panelId + "-hint"} className="visually-hidden">{t("Searches the visible area")}</span>
          </form>
          <button type="button" className={styles.filterOption} onClick={onAvailableOnly} aria-pressed={availableOnly}>
            {availableOnly ? <CircleCheck size={20} strokeWidth={2.2} fill="var(--green)" color="var(--paper)" aria-hidden /> : <Circle size={20} strokeWidth={2} aria-hidden />}
            <span>{t("Available chargers")}</span>
          </button>
          <button
            type="button"
            className={cx(styles.filterOption, styles.filterSaved, favoritesOnly && styles.filterFavorite)}
            onClick={onFavoritesOnly}
            aria-pressed={favoritesOnly}
          >
            <Heart size={20} strokeWidth={2} fill={favoritesOnly ? "currentColor" : "none"} aria-hidden />
            <span>{t("Saved stations")}</span>
          </button>
          <button type="button" className={styles.filterOption} onClick={onLocate} disabled={locating}>
            <LocateFixed size={20} strokeWidth={2} aria-hidden />
            <span>{locating ? t("Locating…") : t("Use my location")}</span>
          </button>
          {locationMessage && <p className={styles.filterMessage} role="status">{feedback(locationMessage)}</p>}
        </div>
      )}
    </div>
  );
}
