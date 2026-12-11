import { errorMessage, type Translate, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import stationSearch from '../../assets/mascot/station-search.png';
import { type Station, request, useSignedIn } from './api';
import { isFavorite, loadFavorites, useFavoriteIds } from './favorites';
import { P } from '../theme';

const { height: SCREEN_H } = Dimensions.get('window');
// Liquid Glass needs iOS 26+; elsewhere the drawer keeps its opaque paper background.
const DRAWER_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
const SNAP_COLLAPSED = 72;
const SNAP_MID = Math.round(SCREEN_H * 0.44);
const SNAP_EXPANDED = Math.round(SCREEN_H * 0.82);
const SNAPS = [SNAP_COLLAPSED, SNAP_MID, SNAP_EXPANDED];

const INITIAL_REGION: Region = {
  latitude: 22.15,
  longitude: -100.97,
  latitudeDelta: 0.25,
  longitudeDelta: 0.40,
};

function nearestSnap(h: number, velocity: number): number {
  const projected = h + velocity * 0.15;
  return SNAPS.reduce((best, s) => Math.abs(s - projected) < Math.abs(best - projected) ? s : best);
}

function markerColor(counts: Station['counts']): string {
  if (counts.available > 0) return P.green;
  if (counts.occupied > 0) return P.occupiedText;
  return P.muted;
}

function availLabel(t: Translate, counts: Station['counts']): string {
  if (counts.available > 0) return t(counts.available === 1 ? '1 available' : '{count} available', { count: counts.available });
  if (counts.occupied > 0) return t('Occupied');
  if (counts.out_of_service > 0) return t('Out of service');
  return t('No reports');
}

function availColors(counts: Station['counts']): { text: string; bg: string } {
  if (counts.available > 0) return { text: P.green, bg: P.available };
  if (counts.occupied > 0) return { text: P.occupiedText, bg: P.occupied };
  if (counts.out_of_service > 0) return { text: P.failureText, bg: P.failure };
  return { text: P.muted, bg: P.wash };
}

export default function Explore() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const isSignedIn = useSignedIn();
  useFavoriteIds();

  const [stations, setStations] = useState<Station[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [search, setSearch] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [region, setRegion] = useState<Region>(INITIAL_REGION);
  const mapRef = useRef<MapView>(null);
  const searchRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [drawerH] = useState(() => new Animated.Value(SNAP_COLLAPSED));
  const drawerHValue = useRef(SNAP_COLLAPSED);
  const [drawerSnap, setDrawerSnap] = useState(SNAP_COLLAPSED);

  useEffect(() => {
    const id = drawerH.addListener(({ value }) => { drawerHValue.current = value; });
    return () => drawerH.removeListener(id);
  }, [drawerH]);

  const snapTo = useCallback((target: number) => {
    setDrawerSnap(target);
    Animated.spring(drawerH, {
      toValue: target,
      useNativeDriver: false,
      tension: 60,
      friction: 10,
    }).start();
  }, [drawerH]);

  /* eslint-disable react-hooks/refs */
  const panResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => {
        const next = Math.max(SNAP_COLLAPSED, Math.min(SNAP_EXPANDED, drawerHValue.current - g.dy));
        drawerH.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        snapTo(nearestSnap(drawerHValue.current, -g.vy * SCREEN_H));
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  /* eslint-enable react-hooks/refs */

  const loadStations = useCallback(async (r?: Region) => {
    const reg = r ?? region;
    const half = reg.latitudeDelta / 2;
    const halfLng = reg.longitudeDelta / 2;
    try {
      setError(null);
      const data = await request<Station[]>(
        `/stations?south=${reg.latitude - half}&west=${reg.longitude - halfLng}&north=${reg.latitude + half}&east=${reg.longitude + halfLng}&limit=200`
      );
      setStations(data);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [region]);

  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { loadStations(); }, []);

  useEffect(() => {
    if (isSignedIn) loadFavorites();
  }, [isSignedIn]);

  const filtered = stations.filter(s => {
    if (availableOnly && s.counts.available === 0) return false;
    if (favoritesOnly && !isFavorite(s.id)) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!s.name.toLowerCase().includes(q) && !s.address.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const hasFilters = availableOnly || favoritesOnly || search.trim().length > 0;

  const topOffset = 10;

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        onRegionChangeComplete={r => { setRegion(r); loadStations(r); }}
        showsUserLocation
        showsCompass={false}
        toolbarEnabled={false}
      >
        {stations.map(s => (
          <Marker
            key={s.id}
            coordinate={{ latitude: s.latitude, longitude: s.longitude }}
            pinColor={markerColor(s.counts)}
            onPress={() => {
              setSelectedId(s.id);
              snapTo(SNAP_MID);
              setFilterOpen(false);
            }}
          />
        ))}
      </MapView>

      {/* Search bar */}
      <View style={[styles.searchWrap, { top: topOffset, right: 14 }]}>
        <TouchableOpacity
          style={[styles.searchBar, filterOpen && styles.searchBarOpen]}
          onPress={() => { setFilterOpen(o => !o); searchRef.current?.focus(); }}
          activeOpacity={0.85}
        >
          <Ionicons name="search" size={16} color={filterOpen ? P.ink : P.muted} />
          <Text style={[styles.searchLabel, { color: filterOpen ? P.ink : P.muted }]}>
            {search.trim() || t("Search")}
          </Text>
          {hasFilters && <View style={styles.filterDot} />}
        </TouchableOpacity>

        {filterOpen && (
          <View style={styles.filterPanel}>
            <TextInput
              ref={searchRef}
              style={styles.filterInput}
              placeholder={t("Station name or address")}
              placeholderTextColor={P.muted}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              onSubmitEditing={() => setFilterOpen(false)}
              autoFocus
            />
            <FilterRow
              label={t("Available chargers")}
              icon="checkmark-circle"
              active={availableOnly}
              onToggle={() => { setAvailableOnly(v => !v); if (drawerHValue.current === SNAP_COLLAPSED) snapTo(SNAP_MID); }}
            />
            <FilterRow
              label={t("Saved stations")}
              icon="heart"
              active={favoritesOnly}
              onToggle={() => { setFavoritesOnly(v => !v); if (drawerHValue.current === SNAP_COLLAPSED) snapTo(SNAP_MID); }}
              activeColor="red"
            />
          </View>
        )}
      </View>

      {/* Bottom drawer */}
      <Animated.View style={[styles.drawer, DRAWER_GLASS && styles.drawerGlass, { height: drawerH, paddingBottom: insets.bottom }]}>
        {DRAWER_GLASS && (
          <GlassView
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            glassEffectStyle="regular"
            colorScheme="light"
            tintColor="rgba(248,247,242,0.55)"
          />
        )}
        {/* Grip */}
        <View {...panResponder.panHandlers} style={styles.grip}>
          <View style={styles.gripHandle} />
          <View style={styles.gripRow}>
            <View style={styles.gripLeft}>
              <Text style={styles.gripTitle}>
                {error && !stations.length ? t("Could not load stations") : t("Stations in view")}
              </Text>
              {filtered.length > 0 && (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{filtered.length}</Text>
                </View>
              )}
            </View>
            <View style={styles.gripActions}>
              <GripButton label={t("Refresh stations")} icon="refresh" onPress={() => loadStations()} />
              <GripButton label={t("Collapse station list")} icon="chevron-down" onPress={() => {
                const idx = SNAPS.indexOf(Math.round(drawerHValue.current));
                if (idx > 0) snapTo(SNAPS[idx - 1]);
                else snapTo(SNAP_COLLAPSED);
              }} />
              {drawerSnap === SNAP_COLLAPSED && (
                <TouchableOpacity style={styles.showListBtn} onPress={() => snapTo(SNAP_MID)}>
                  <Ionicons name="chevron-up" size={12} color={P.ink} />
                  <Text style={styles.showListText}>{t("Show list")}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        {/* Station list */}
        <ScrollView
          style={styles.list}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => setFilterOpen(false)}
        >
          {loading ? (
            <ActivityIndicator color={P.green} style={{ marginTop: 24 }} />
          ) : error && !stations.length ? (
            <ErrorRow message={errorMessage(t, error)} onRetry={() => loadStations()} />
          ) : filtered.length === 0 ? (
            <EmptyRow hasFilters={hasFilters} onClear={() => { setSearch(''); setAvailableOnly(false); setFavoritesOnly(false); }} />
          ) : (
            filtered.map((s, i) => (
              <React.Fragment key={s.id}>
                <StationRow
                  station={s}
                  selected={selectedId === s.id}
                  onPress={() => {
                    setSelectedId(s.id);
                    setFilterOpen(false);
                    router.push(`/stations/${s.id}`);
                  }}
                />
                {i < filtered.length - 1 && <View style={styles.separator} />}
              </React.Fragment>
            ))
          )}
          <View style={{ height: 20 }} />
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function StationRow({ station: s, selected, onPress }: { station: Station; selected: boolean; onPress: () => void }) {
  const { t } = useLanguage();
  const favIds = useFavoriteIds();
  const fav = favIds.has(s.id);
  const colors = availColors(s.counts);
  const total = Object.values(s.counts).reduce((a, b) => a + b, 0);
  return (
    <Pressable
      style={[styles.row, selected && styles.rowSelected]}
      onPress={onPress}
    >
      <View style={styles.rowLeft}>
        <Text style={styles.rowName} numberOfLines={1}>{s.name}</Text>
        <Text style={styles.rowAddress} numberOfLines={1}>{s.address}</Text>
        <Text style={styles.rowChargers}>{total} {total === 1 ? 'charger' : 'chargers'}</Text>
      </View>
      <View style={styles.rowRight}>
        <View style={[styles.chip, { backgroundColor: colors.bg }]}>
          <Text style={[styles.chipText, { color: colors.text }]}>{availLabel(t, s.counts)}</Text>
        </View>
        {fav && <Ionicons name="heart" size={18} color="rgb(220,38,38)" style={{ marginTop: 4 }} />}
      </View>
    </Pressable>
  );
}

function FilterRow({ label, icon, active, onToggle, activeColor }: { label: string; icon: string; active: boolean; onToggle: () => void; activeColor?: string }) {
  return (
    <TouchableOpacity style={styles.filterRow} onPress={onToggle}>
      <Ionicons
        name={(active ? icon.replace('-outline', '') : icon + '-outline') as any}
        size={16}
        color={active ? (activeColor ?? P.green) : P.muted}
      />
      <Text style={[styles.filterRowText, active && { color: active ? (activeColor ?? P.green) : P.ink }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function GripButton({ label, icon, onPress }: { label: string; icon: string; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} style={styles.gripBtn} onPress={onPress}>
      <Ionicons name={icon as any} size={13} color={P.green} />
    </TouchableOpacity>
  );
}

function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <View style={[styles.msgBox, { backgroundColor: P.failure }]}>
      <Text style={{ color: P.failureText, fontSize: 14 }}>{message}</Text>
      <TouchableOpacity onPress={onRetry} style={{ marginTop: 8 }}>
        <Text style={{ color: P.failureText, fontWeight: '600' }}>{t("Retry")}</Text>
      </TouchableOpacity>
    </View>
  );
}

function EmptyRow({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  const { t } = useLanguage();
  return (
    <View style={styles.msgBox}>
      <Image source={stationSearch} style={styles.emptyIllustration} resizeMode="contain" />
      <Text style={{ fontWeight: '700', fontSize: 15, color: P.ink, marginBottom: 4 }}>
        {hasFilters ? t("No matching stations") : t("No stations in this area")}
      </Text>
      <Text style={{ fontSize: 14, color: P.muted }}>
        {hasFilters ? t("Try different filters or clear them.") : t("Move the map to explore another area.")}
      </Text>
      {hasFilters && (
        <TouchableOpacity onPress={onClear} style={{ marginTop: 10 }}>
          <Text style={{ color: P.green, fontWeight: '600' }}>{t("Clear filters")}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  map: { ...StyleSheet.absoluteFill },
  emptyIllustration: { width: 64, height: 64, marginBottom: 6 },

  searchWrap: { position: 'absolute', maxWidth: 300 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: P.paper,
    borderRadius: 999,
    paddingHorizontal: 14,
    height: 50,
    shadowColor: P.ink,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  searchBarOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  searchLabel: { fontSize: 14, fontWeight: '500', flex: 1 },
  filterDot: { width: 7, height: 7, borderRadius: 999, backgroundColor: P.green },
  filterPanel: {
    backgroundColor: P.paper,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    padding: 12,
    gap: 4,
    shadowColor: P.ink,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  filterInput: {
    backgroundColor: P.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 44,
    color: P.ink,
    fontSize: 14,
    marginBottom: 4,
  },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  filterRowText: { fontSize: 14, fontWeight: '600', color: P.ink },

  drawer: {
    position: 'absolute',
    bottom: 0,
    left: 6,
    right: 6,
    backgroundColor: P.paper,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: P.ink,
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
    overflow: 'hidden',
  },
  // The tinted GlassView supplies the surface, so the map shows through softly.
  drawerGlass: { backgroundColor: 'transparent' },
  grip: { paddingBottom: 2 },
  gripHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: P.line,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  gripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    minHeight: 44,
  },
  gripLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  gripTitle: { fontSize: 16, fontWeight: '700', color: P.ink },
  countBadge: {
    backgroundColor: P.lime,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  countText: { fontSize: 11, fontWeight: '800', color: P.ink },
  gripActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  gripBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: P.wash,
    alignItems: 'center',
    justifyContent: 'center',
    margin: 5,
  },
  showListBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: P.lime,
    borderRadius: 999,
    paddingHorizontal: 12,
    height: 34,
    marginLeft: 4,
  },
  showListText: { fontSize: 13, fontWeight: '600', color: P.ink },

  list: { flex: 1 },
  separator: { height: 0.5, backgroundColor: P.line, marginLeft: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  rowSelected: { backgroundColor: P.wash, borderRadius: 10 },
  rowLeft: { flex: 1 },
  rowName: { fontSize: 15, fontWeight: '700', color: P.ink, marginBottom: 2 },
  rowAddress: { fontSize: 12, color: P.muted, marginBottom: 1 },
  rowChargers: { fontSize: 12, color: P.muted },
  rowRight: { alignItems: 'flex-end', paddingTop: 1, gap: 4, marginLeft: 12 },
  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 11, fontWeight: '600' },

  msgBox: { margin: 20, padding: 14, borderRadius: 12, backgroundColor: P.wash },
});
