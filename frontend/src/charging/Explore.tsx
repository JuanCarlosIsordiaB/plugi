import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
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
import { type Station, request, useSignedIn } from './api';
import { isFavorite, loadFavorites, useFavoriteIds } from './favorites';
import { P } from '../theme';

const { height: SCREEN_H } = Dimensions.get('window');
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

function availLabel(counts: Station['counts']): string {
  if (counts.available > 0) return `${counts.available} available`;
  if (counts.occupied > 0) return 'Occupied';
  if (counts.out_of_service > 0) return 'Out of service';
  return 'No reports';
}

function availColors(counts: Station['counts']): { text: string; bg: string } {
  if (counts.available > 0) return { text: P.green, bg: P.available };
  if (counts.occupied > 0) return { text: P.occupiedText, bg: P.occupied };
  if (counts.out_of_service > 0) return { text: P.failureText, bg: P.failure };
  return { text: P.muted, bg: P.wash };
}

function StationMarker({ counts }: { station: Station; counts: Station['counts'] }) {
  const colors = availColors(counts);
  const label = availLabel(counts);
  return (
    <View style={[markerStyles.wrap, { backgroundColor: colors.bg, borderColor: colors.text + '99' }]}>
      <Text style={[markerStyles.text, { color: colors.text }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const markerStyles = StyleSheet.create({
  wrap: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    shadowColor: '#1E2822',
    shadowOpacity: 0.14,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  text: { fontSize: 11, fontWeight: '700' },
});

export default function Explore() {
  const insets = useSafeAreaInsets();
  const isSignedIn = useSignedIn();
  useFavoriteIds();

  const [stations, setStations] = useState<Station[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [region, setRegion] = useState<Region>(INITIAL_REGION);
  const mapRef = useRef<MapView>(null);
  const searchRef = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any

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
      setError(e instanceof Error ? e.message : 'Could not load stations');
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

  const headerTop = insets.top + 6;

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        mapType="mutedStandard"
        onRegionChangeComplete={r => { setRegion(r); loadStations(r); }}
        showsUserLocation
        showsCompass={false}
        toolbarEnabled={false}
        showsPointsOfInterests={false}
      >
        {stations.map(s => (
          <Marker
            key={s.id}
            coordinate={{ latitude: s.latitude, longitude: s.longitude }}
            tracksViewChanges={false}
            onPress={() => {
              setSelectedId(s.id);
              snapTo(SNAP_MID);
              setFilterOpen(false);
            }}
          >
            <StationMarker station={s} counts={s.counts} />
          </Marker>
        ))}
      </MapView>

      {/* Floating header nav — matches iOS BuscaPilaHome header with thinMaterial blur */}
      <BlurView intensity={60} tint="light" style={[styles.headerWrap, { top: headerTop }]}>
        <View style={styles.headerInner}>
          <TouchableOpacity style={styles.brandBtn} activeOpacity={0.8}>
            <View style={styles.brandIcon}>
              <Ionicons name="flash" size={16} color={P.green} />
            </View>
            <Text style={styles.brandText}>buscaPila</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }} />
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => router.push('/messages')}>
            <Ionicons name="chatbubble-outline" size={20} color={P.green} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => router.push('/login')}>
            <Ionicons name="person-circle-outline" size={22} color={P.green} />
          </TouchableOpacity>
        </View>
      </BlurView>

      {/* Search bar */}
      <View style={[styles.searchWrap, { top: headerTop + 54, left: 14 }]}>
        <TouchableOpacity
          style={[styles.searchBar, filterOpen && styles.searchBarOpen]}
          onPress={() => { setFilterOpen(o => !o); (searchRef.current as any)?.focus(); }}
          activeOpacity={0.85}
        >
          <Ionicons name="search" size={15} color={P.ink} style={{ fontWeight: '700' }} />
          <Text style={styles.searchLabel}>
            {hasFilters ? 'Search & filters' : 'Search stations'}
          </Text>
          {hasFilters && (
            <Ionicons name="options" size={15} color={P.green} />
          )}
        </TouchableOpacity>

        {filterOpen && (
          <View style={styles.filterPanel}>
            <TextInput
              ref={searchRef}
              style={styles.filterInput}
              placeholder="Station name or address"
              placeholderTextColor={P.muted}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              onSubmitEditing={() => setFilterOpen(false)}
              autoFocus
            />
            <FilterRow
              label="Available chargers"
              icon="checkmark-circle"
              active={availableOnly}
              onToggle={() => { setAvailableOnly(v => !v); if (drawerHValue.current === SNAP_COLLAPSED) snapTo(SNAP_MID); }}
            />
            <FilterRow
              label="Saved stations"
              icon="heart"
              active={favoritesOnly}
              onToggle={() => { setFavoritesOnly(v => !v); if (drawerHValue.current === SNAP_COLLAPSED) snapTo(SNAP_MID); }}
              activeColor="red"
            />
          </View>
        )}
      </View>

      {/* Bottom drawer */}
      <Animated.View style={[styles.drawer, { height: drawerH, paddingBottom: insets.bottom }]}>
        {/* Grip */}
        <View {...panResponder.panHandlers} style={styles.grip}>
          <View style={styles.gripHandle} />
          <View style={styles.gripRow}>
            <View style={styles.gripLeft}>
              <Text style={styles.gripTitle}>
                {error && !stations.length ? 'Could not load stations' : 'Stations in view'}
              </Text>
              {filtered.length > 0 && (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{filtered.length}</Text>
                </View>
              )}
            </View>
            <View style={styles.gripActions}>
              <GripButton icon="refresh" onPress={() => loadStations()} />
              <GripButton icon="chevron-down" onPress={() => {
                const idx = SNAPS.indexOf(Math.round(drawerHValue.current));
                if (idx > 0) snapTo(SNAPS[idx - 1]);
                else snapTo(SNAP_COLLAPSED);
              }} />
              {drawerSnap === SNAP_COLLAPSED && (
                <TouchableOpacity style={styles.showListBtn} onPress={() => snapTo(SNAP_MID)}>
                  <Ionicons name="chevron-up" size={12} color={P.ink} />
                  <Text style={styles.showListText}>Show list</Text>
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
            <ErrorRow message={error} onRetry={() => loadStations()} />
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
          <Text style={[styles.chipText, { color: colors.text }]}>{availLabel(s.counts)}</Text>
        </View>
        {fav && <Ionicons name="heart" size={10} color="rgba(220,38,38,0.75)" style={{ marginTop: 4 }} />}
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

function GripButton({ icon, onPress }: { icon: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.gripBtn} onPress={onPress}>
      <Ionicons name={icon as any} size={13} color={P.green} />
    </TouchableOpacity>
  );
}

function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={[styles.msgBox, { backgroundColor: P.failure }]}>
      <Text style={{ color: P.failureText, fontSize: 14 }}>{message}</Text>
      <TouchableOpacity onPress={onRetry} style={{ marginTop: 8 }}>
        <Text style={{ color: P.failureText, fontWeight: '600' }}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

function EmptyRow({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  return (
    <View style={styles.msgBox}>
      <Ionicons name="map-outline" size={20} color={P.ink} style={{ marginBottom: 6 }} />
      <Text style={{ fontWeight: '700', fontSize: 15, color: P.ink, marginBottom: 4 }}>
        {hasFilters ? 'No matching stations' : 'No stations in this area'}
      </Text>
      <Text style={{ fontSize: 14, color: P.muted }}>
        {hasFilters ? 'Try different filters or clear them.' : 'Move the map to explore another area.'}
      </Text>
      {hasFilters && (
        <TouchableOpacity onPress={onClear} style={{ marginTop: 10 }}>
          <Text style={{ color: P.green, fontWeight: '600' }}>Clear filters</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  map: { ...StyleSheet.absoluteFill },

  headerWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: P.green,
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
    borderWidth: 1,
    borderColor: P.green + '2E',
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: P.surface + 'A0',
  },
  brandBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingRight: 4 },
  brandIcon: {
    width: 34, height: 34,
    backgroundColor: P.lime,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { fontSize: 20, fontWeight: '700', color: P.ink, letterSpacing: -0.5 },
  headerIconBtn: {
    width: 36, height: 36,
    backgroundColor: P.wash + 'CC',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  searchWrap: { position: 'absolute', maxWidth: 330 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: P.paper,
    borderRadius: 999,
    paddingHorizontal: 18,
    height: 50,
    shadowColor: P.ink,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  searchBarOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  searchLabel: { fontSize: 14, fontWeight: '600', color: P.ink, flex: 1 },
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
    left: 0,
    right: 0,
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
  grip: { paddingBottom: 2 },
  gripHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: P.green + '72',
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
