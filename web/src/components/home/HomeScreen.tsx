"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { PanelLeftOpen } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useGeolocation, type Position } from "@/hooks/useGeolocation";
import { useMediaQuery, useReducedMotion } from "@/hooks/useMediaQuery";
import { useStoredFlag } from "@/hooks/useStoredFlag";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { useFavorites } from "@/lib/favorites";
import {
  distanceMeters, groupPins, nextRefreshDelay, searchStations, showsChargers, stationPins, stationsQuery,
  type PinGroup, type Station, type Viewport,
} from "@/lib/stations";
import { AppHeader } from "./AppHeader";
import { SearchControls } from "./SearchControls";
import { StationDetail, type StationReference } from "./StationDetail";
import { StationDrawer, type Detent } from "./StationDrawer";
import { StationMap, type MapRegionChange, type StationMapApi } from "./StationMap";
import { StationResults } from "./StationResults";
import styles from "./home.module.css";

const INITIAL_VIEWPORT: Viewport = { south: 22.025, west: -101.17, north: 22.275, east: -100.77 };
const PANEL_ID = "station-panel";
const PANEL_HIDDEN_KEY = "bp.desktopPanelHidden";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MapRequest {
  viewport: Viewport;
  includeChargers: boolean;
  revision: number;
}

function sameViewport(a: Viewport, b: Viewport) {
  return a.south === b.south && a.west === b.west && a.north === b.north && a.east === b.east;
}

/** The map home screen: PlugiHome + StationMapView from the iOS app. */
export function HomeScreen() {
  const { t, language, locale } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const stationParam = searchParams.get("station");
  const openStationId = stationParam && UUID.test(stationParam) ? stationParam.toLowerCase() : null;

  const favorites = useFavorites();
  const reduceMotion = useReducedMotion();
  const desktop = useMediaQuery("(min-width: 900px)");
  const mapApi = useRef<StationMapApi>(null);
  const [panelHiddenPreference, setPanelHiddenPreference] = useStoredFlag(PANEL_HIDDEN_KEY);
  // Only animate after a user toggle, so a stored "hidden" preference does not slide the panel away on load.
  const [panelAnimates, setPanelAnimates] = useState(false);
  const panelFocus = useRef<"show" | "hide" | null>(null);
  const hidePanelButton = useRef<HTMLButtonElement>(null);
  const showPanelButton = useRef<HTMLButtonElement>(null);

  const [detent, setDetent] = useState<Detent>(0);
  const [grip, setGrip] = useState(64);
  const [containerHeight, setContainerHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [request, setRequest] = useState<MapRequest>({ viewport: INITIAL_VIEWPORT, includeChargers: false, revision: 0 });
  const [region, setRegion] = useState({ centerLatitude: 22.15, longitudeDelta: 0.4, width: 0 });
  const [stations, setStations] = useState<Station[] | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [groupedIds, setGroupedIds] = useState<ReadonlySet<string> | null>(null);
  const [scrollRequest, setScrollRequest] = useState(0);
  const [opened, setOpened] = useState<StationReference | null>(null);
  const [mapRevision, setMapRevision] = useState(0);
  const pushedDetail = useRef(false);
  const hasStations = useRef(false);
  // Stations opened from a pin or the list, which are already in view. Any other ?station= is a link from elsewhere.
  const openedHere = useRef(new Set<string>());

  const container = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (container.current) setContainerHeight(container.current.clientHeight);
      if (header.current) setHeaderHeight(header.current.offsetHeight);
    });
    if (container.current) observer.observe(container.current);
    if (header.current) observer.observe(header.current);
    return () => observer.disconnect();
  }, []);

  const reload = useCallback(() => setRequest((previous) => ({ ...previous, revision: previous.revision + 1 })), []);

  // Debounced station loading with refreshes scheduled at the next status change (StationMapView.loadStations).
  useEffect(() => {
    const controller = new AbortController();
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(() => {
      setError(null);
      api<Station[]>(stationsQuery(request.viewport, request.includeChargers), { signal: controller.signal })
        .then((result) => {
          hasStations.current = true;
          setStations(result);
          setReceivedAt(performance.now());
          const delay = nextRefreshDelay(result);
          if (delay !== undefined) refresh = setTimeout(reload, delay * 1000 + 150);
        })
        .catch((reason: unknown) => {
          if (isAbort(reason)) return;
          setError(errorFeedback(reason));
          if (hasStations.current) refresh = setTimeout(reload, 20_000);
        });
    }, 250);
    return () => {
      clearTimeout(debounce);
      clearTimeout(refresh);
      controller.abort();
    };
  }, [request, reload]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") reload();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const closeSearch = () => {
    setSearchOpen(false);
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
  };

  function setPanelHidden(hidden: boolean, moveFocus: boolean) {
    setPanelAnimates(true);
    panelFocus.current = moveFocus ? (hidden ? "hide" : "show") : null;
    setPanelHiddenPreference(hidden);
  }

  const setDrawer = (next: Detent) => {
    if (next === 2) closeSearch();
    setDetent(next);
  };

  const onLocated = useCallback((position: Position) => {
    setSearch("");
    setSelectedId(null);
    setGroupedIds(null);
    setSearchOpen(false);
    mapApi.current?.show([position.longitude, position.latitude], 0.065);
  }, []);
  const location = useGeolocation(onLocated);

  // Next.js keeps this screen hidden between navigations and recreates its map when it is shown again.
  useEffect(() => {
    const ids = openedHere.current;
    return () => ids.clear();
  }, []);

  useEffect(() => {
    if (!opened || opened.id !== openStationId || openedHere.current.has(opened.id)) return;
    openedHere.current.add(opened.id);
    setSelectedId(opened.id);
    mapApi.current?.show([opened.longitude, opened.latitude], 0.065);
  }, [opened, openStationId]);

  const filtered = useMemo(() => {
    const matches = searchStations(stations ?? [], search).filter((station) =>
      (!availableOnly || station.counts.available > 0)
      && (!favoritesOnly || favorites.ids.has(station.id)));
    const origin = location.position;
    if (!origin) return matches;
    return matches
      .map((station) => [station, distanceMeters(origin, station)] as const)
      .sort((a, b) => a[1] - b[1])
      .map(([station]) => station);
  }, [stations, search, availableOnly, favoritesOnly, favorites.ids, location.position]);

  const listed = groupedIds ? filtered.filter((station) => groupedIds.has(station.id)) : filtered;

  const groups = useMemo(() => {
    const pins = filtered.flatMap((station) => stationPins(station, request.includeChargers, language));
    return groupPins(pins, region.width, region, request.includeChargers, language);
  }, [filtered, region, request.includeChargers, language]);

  function onRegionChange(change: MapRegionChange) {
    setRegion({ centerLatitude: change.centerLatitude, longitudeDelta: change.longitudeDelta, width: change.width });
    const includeChargers = showsChargers(change.longitudeDelta, change.width);
    if (!sameViewport(request.viewport, change.viewport) || request.includeChargers !== includeChargers) {
      if (change.moved || request.includeChargers !== includeChargers) setGroupedIds(null);
      setRequest((previous) => ({ ...previous, viewport: change.viewport, includeChargers }));
    }
  }

  function selectGroup(group: PinGroup) {
    if (group.pins.length > 1 && !request.includeChargers) {
      mapApi.current?.zoom(group.coordinate, 0.3);
      return;
    }
    const ids = new Set(group.pins.map((pin) => pin.stationId));
    const station = ids.size === 1 ? stations?.find((candidate) => ids.has(candidate.id)) : undefined;
    // Leaves the list at this selection, so going back from the detail lands on the matching card.
    if (detent === 0) setDrawer(1);
    setScrollRequest((value) => value + 1);
    if (station) {
      setGroupedIds(null);
      openStation(station);
      return;
    }
    // Several stations share this pin even at street level, so the list lets the user choose one.
    closeSearch();
    setGroupedIds(ids);
    setSelectedId(null);
    if (desktop && panelHiddenPreference) setPanelHidden(false, false);
    if (openStationId) closeStation();
  }

  function openStation(station: Station) {
    openedHere.current.add(station.id);
    setSelectedId(station.id);
    setOpened({ id: station.id, name: station.name, address: station.address, latitude: station.latitude, longitude: station.longitude });
    closeSearch();
    if (station.id === openStationId) return;
    const url = "/?station=" + station.id;
    if (openStationId) {
      // Desktop pins stay clickable beside the detail; replacing keeps Back pointing at the list.
      router.replace(url, { scroll: false });
      return;
    }
    pushedDetail.current = true;
    router.push(url, { scroll: false });
  }

  function closeStation() {
    if (pushedDetail.current) {
      pushedDetail.current = false;
      router.back();
    } else {
      router.replace("/", { scroll: false });
    }
  }

  const listedReference = openStationId ? stations?.find((station) => station.id === openStationId) : undefined;
  const initialReference = opened?.id === openStationId ? opened : listedReference
    ? { id: listedReference.id, name: listedReference.name, address: listedReference.address, latitude: listedReference.latitude, longitude: listedReference.longitude }
    : undefined;

  const hasFilters = availableOnly || favoritesOnly || search.trim().length > 0;
  const title = t(error && stations === null ? "Could not load stations" : groupedIds ? "Selected stations" : "Stations in view");

  const available = Math.max(0, containerHeight - headerHeight);
  const expanded = Math.max(grip, available - 62);
  const heights = [grip, grip + (expanded - grip) / 2, expanded] as const;
  const detailOpen = openStationId !== null;
  const showSearch = desktop || detent !== 2;
  // The station detail replaces the panel on desktop, so a deep link always shows it.
  const panelHidden = desktop && panelHiddenPreference && !detailOpen;

  useEffect(() => {
    const target = panelFocus.current;
    panelFocus.current = null;
    if (target === "hide") showPanelButton.current?.focus();
    else if (target === "show") hidePanelButton.current?.focus();
  }, [panelHidden]);

  const detail = detailOpen && (
    <StationDetail
      key={openStationId}
      stationId={openStationId}
      initial={initialReference}
      refreshRevision={mapRevision}
      onLoaded={setOpened}
      onBack={closeStation}
      onReported={() => {
        setMapRevision((value) => value + 1);
        reload();
      }}
    />
  );

  return (
    <div
      ref={container}
      className={cx(styles.home, desktop && styles.homeDesktop)}
      style={{ "--header-h": `${headerHeight}px`, "--drawer-h": `${desktop ? 0 : heights[detent]}px` } as CSSProperties}
    >
      <div className={styles.mapLayer} inert={detailOpen && !desktop} aria-hidden={detailOpen && !desktop}>
        <StationMap
          ref={mapApi}
          initialViewport={INITIAL_VIEWPORT}
          groups={groups}
          selectedId={selectedId}
          includeChargers={request.includeChargers}
          receivedAt={receivedAt}
          userPosition={location.position}
          reduceMotion={reduceMotion}
          bottomInset={desktop ? 0 : heights[detent]}
          onRegionChange={onRegionChange}
          onSelect={selectGroup}
        />
        {showSearch && (
          <div className={cx(styles.searchLayer, panelHidden && styles.searchLayerPanelHidden, panelAnimates && styles.panelAnimates)}>
            {panelHidden && (
              <button
                ref={showPanelButton}
                type="button"
                className={cx(styles.showList, styles.showPanel)}
                onClick={() => setPanelHidden(false, true)}
                aria-label={stations === null ? t("Show station list") : t(listed.length === 1 ? "Show station list, {0} station" : "Show station list, {0} stations", listed.length)}
                aria-expanded={false}
                aria-controls={PANEL_ID}
              >
                <span>
                  <PanelLeftOpen size={16} strokeWidth={2.4} aria-hidden />
                  {t("Show list")}
                  {stations !== null && <span className={styles.showPanelCount}>{listed.length.toLocaleString(locale)}</span>}
                </span>
              </button>
            )}
            <SearchControls
              open={searchOpen}
              onOpenChange={setSearchOpen}
              search={search}
              onSearch={(value) => {
                setSearch(value);
                setGroupedIds(null);
              }}
              onSubmit={() => {
                setSearchOpen(false);
                if (panelHidden) setPanelHidden(false, false);
                setDrawer(1);
              }}
              availableOnly={availableOnly}
              onAvailableOnly={() => {
                setAvailableOnly((value) => !value);
                setGroupedIds(null);
                if (detent === 0) setDrawer(1);
              }}
              favoritesOnly={favoritesOnly}
              onFavoritesOnly={() => {
                setFavoritesOnly((value) => !value);
                setGroupedIds(null);
                if (detent === 0) setDrawer(1);
              }}
              locating={location.locating}
              locationMessage={location.message}
              onLocate={() => {
                if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
                location.locate();
              }}
            />
          </div>
        )}
      </div>

      <div
        className={cx(styles.drawerLayer, panelHidden && styles.drawerLayerHidden, panelAnimates && styles.panelAnimates)}
        inert={(detailOpen && !desktop) || panelHidden}
        hidden={detailOpen && desktop}
      >
        <StationDrawer
          mode={desktop ? "side" : "sheet"}
          heights={heights}
          detent={detent}
          onDetent={setDrawer}
          onGripHeight={setGrip}
          title={title}
          count={stations === null ? null : listed.length}
          onRefresh={reload}
          reduceMotion={reduceMotion}
          panelId={PANEL_ID}
          onHide={desktop ? () => setPanelHidden(true, true) : undefined}
          hideButtonRef={hidePanelButton}
        >
          <StationResults
            stations={stations}
            listed={listed}
            error={error}
            grouped={groupedIds !== null}
            selectedId={selectedId}
            scrollRequest={scrollRequest}
            position={location.position}
            hasFilters={hasFilters}
            favoritesOnlyEmpty={favoritesOnly && !availableOnly && search.trim().length === 0}
            isFavorite={favorites.isFavorite}
            onShowAll={() => setGroupedIds(null)}
            onClearFilters={() => {
              setSearch("");
              setAvailableOnly(false);
              setFavoritesOnly(false);
              setGroupedIds(null);
            }}
            onRetry={reload}
            onOpen={openStation}
          />
        </StationDrawer>
      </div>

      {detail && <div className={cx(styles.detailLayer, desktop && styles.detailLayerSide)}>{detail}</div>}

      <AppHeader ref={header} />
    </div>
  );
}
