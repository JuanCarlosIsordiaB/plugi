import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Auth from './Auth';
import { type Charger, type StationDetail, request, useSignedIn } from './api';
import { isFavorite, toggleFavorite, useFavoriteIds } from './favorites';
import { P } from '../theme';

type Status = 'available' | 'occupied' | 'out_of_service' | 'unreported';

function statusColors(status: Status): { text: string; bg: string } {
  if (status === 'available') return { text: P.green, bg: P.available };
  if (status === 'occupied') return { text: P.occupiedText, bg: P.occupied };
  if (status === 'out_of_service') return { text: P.failureText, bg: P.failure };
  return { text: P.muted, bg: P.wash };
}

function statusLabel(status: Status): string {
  if (status === 'available') return 'Available';
  if (status === 'occupied') return 'Occupied';
  if (status === 'out_of_service') return 'Out of service';
  return 'No reports';
}

function StatusChip({ status, label }: { status: Status; label?: string }) {
  const c = statusColors(status);
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.text }]}>{label ?? statusLabel(status)}</Text>
    </View>
  );
}

function ConnectorTag({ type }: { type: string }) {
  return (
    <View style={styles.connectorTag}>
      <Text style={styles.connectorText}>{type}</Text>
    </View>
  );
}

export default function Station() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const isSignedIn = useSignedIn();
  useFavoriteIds();

  const [detail, setDetail] = useState<StationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [favError, setFavError] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);

  const fav = detail ? isFavorite(detail.id) : false;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    request<StationDetail>(`/stations/${encodeURIComponent(id)}`)
      .then(d => { if (!cancelled) { setDetail(d); setLoading(false); } })
      .catch(e => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [id]);

  const handleFavorite = async () => {
    if (!detail) return;
    if (!isSignedIn) { setShowAuth(true); return; }
    setFavError(null);
    try { await toggleFavorite(detail.id); }
    catch (e) { setFavError(e instanceof Error ? e.message : 'Error'); }
  };

  const mapRegion: Region | undefined = detail
    ? { latitude: detail.latitude, longitude: detail.longitude, latitudeDelta: 0.008, longitudeDelta: 0.008 }
    : undefined;

  const availableCounts = detail
    ? {
        available: detail.counts.available,
        occupied: detail.counts.occupied,
        out_of_service: detail.counts.out_of_service,
        unreported: detail.counts.unreported,
      }
    : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* Nav bar */}
      <View style={styles.navBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={16} color={P.green} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.navRight}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => { setLoading(true); setError(null); request<StationDetail>(`/stations/${id}`).then(d => { setDetail(d); setLoading(false); }).catch(e => { setError(e.message); setLoading(false); }); }}>
            <Ionicons name="refresh" size={18} color={P.ink} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={handleFavorite}>
            <Ionicons name={fav ? 'heart' : 'heart-outline'} size={18} color={fav ? 'red' : P.muted} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.divider} />

      {loading ? (
        <ActivityIndicator color={P.green} style={{ marginTop: 40 }} />
      ) : error ? (
        <View style={[styles.errorBox, { margin: 20 }]}>
          <Text style={{ color: P.failureText }}>{error}</Text>
        </View>
      ) : detail ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Heading */}
          <Text style={styles.stationName}>{detail.name}</Text>
          <Text style={styles.stationAddress}>{detail.address}</Text>

          {/* Availability pills */}
          {availableCounts && (
            <View style={styles.pillRow}>
              {availableCounts.available > 0 && <StatusChip status="available" label={`${availableCounts.available} available`} />}
              {availableCounts.occupied > 0 && <StatusChip status="occupied" label={`${availableCounts.occupied} occupied`} />}
              {availableCounts.out_of_service > 0 && <StatusChip status="out_of_service" label="Out of service" />}
              {availableCounts.unreported > 0 && availableCounts.available === 0 && availableCounts.occupied === 0 && (
                <StatusChip status="unreported" label="No reports" />
              )}
            </View>
          )}

          {/* Mini map */}
          {mapRegion && (
            <MapView
              style={styles.miniMap}
              initialRegion={mapRegion}
              scrollEnabled={false}
              zoomEnabled={false}
              pitchEnabled={false}
              rotateEnabled={false}
            >
              <Marker coordinate={{ latitude: detail.latitude, longitude: detail.longitude }} pinColor={P.green} />
            </MapView>
          )}

          {/* Fav error */}
          {favError && (
            <View style={styles.errorBox}>
              <Text style={{ color: P.failureText, fontSize: 13 }}>{favError}</Text>
            </View>
          )}

          {/* Chargers */}
          <View style={styles.chargersSection}>
            <View style={styles.chargersSectionHeader}>
              <Text style={styles.sectionTitle}>Chargers</Text>
              <StatusChip status={detail.counts.available > 0 ? 'available' : detail.counts.occupied > 0 ? 'occupied' : 'unreported'} />
            </View>

            {detail.chargers.length === 0 ? (
              <Text style={{ color: P.muted, fontSize: 14, marginTop: 8 }}>No chargers listed.</Text>
            ) : (
              detail.chargers.map((charger, i) => (
                <ChargerCard key={charger.id} charger={charger} number={i + 1} onReport={() => router.push(`/stations/${id}/report?charger=${charger.id}`)} />
              ))
            )}
          </View>
        </ScrollView>
      ) : null}

      <Modal visible={showAuth} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowAuth(false)}>
        <View style={[styles.root, { paddingTop: insets.top }]}>
          <View style={styles.navBar}>
            <View style={{ flex: 1 }} />
            <TouchableOpacity style={styles.iconBtn} onPress={() => setShowAuth(false)}>
              <Ionicons name="close" size={20} color={P.muted} />
            </TouchableOpacity>
          </View>
          <Auth onDone={() => setShowAuth(false)} />
        </View>
      </Modal>
    </View>
  );
}

function ChargerCard({ charger, number, onReport }: { charger: Charger; number: number; onReport: () => void }) {
  const c = statusColors(charger.status as Status);
  return (
    <View style={[styles.chargerCard, { overflow: 'hidden' }]}>
      {/* Left accent bar matching iOS */}
      <View style={[styles.accentBar, { backgroundColor: c.text + 'BF' }]} />
      <View style={styles.chargerContent}>
        <View style={styles.chargerTop}>
          {charger.latitude && (
            <View style={styles.pinBadge}>
              <Text style={styles.pinText}>{number}</Text>
            </View>
          )}
          <Text style={styles.chargerLabel} numberOfLines={1}>{charger.label}</Text>
          <View style={[styles.chip, { backgroundColor: c.bg }]}>
            <Text style={[styles.chipText, { color: c.text }]}>{statusLabel(charger.status as Status)}</Text>
          </View>
        </View>
        {charger.connectorTypes.length > 0 && (
          <View style={styles.connectorRow}>
            {charger.connectorTypes.map(t => <ConnectorTag key={t} type={t} />)}
          </View>
        )}
        <View style={styles.reportRow}>
          <View style={{ flex: 1 }} />
          <TouchableOpacity style={styles.reportBtn} onPress={onReport}>
            <Text style={styles.reportBtnText}>Report status</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  navBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  backText: { fontSize: 14, fontWeight: '600', color: P.green },
  navRight: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  divider: { height: 0.5, backgroundColor: P.line },

  scroll: { padding: 16, paddingBottom: 40 },
  stationName: { fontSize: 22, fontWeight: '800', color: P.ink, marginBottom: 4 },
  stationAddress: { fontSize: 14, color: P.muted, marginBottom: 14 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 20 },

  miniMap: { height: 200, borderRadius: 16, overflow: 'hidden', marginBottom: 20 },

  chargersSection: { gap: 10 },
  chargersSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: P.ink },

  chargerCard: {
    backgroundColor: P.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: P.line,
    shadowColor: P.ink,
    shadowOpacity: 0.07,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    flexDirection: 'row',
  },
  accentBar: { width: 5, borderTopLeftRadius: 15, borderBottomLeftRadius: 15 },
  chargerContent: { flex: 1, padding: 13, paddingLeft: 10 },
  chargerTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  pinBadge: { backgroundColor: P.lime, borderRadius: 999, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  pinText: { fontSize: 10, fontWeight: '800', color: P.ink },
  chargerLabel: { fontSize: 15, fontWeight: '700', color: P.ink, flex: 1 },
  connectorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  connectorTag: { backgroundColor: P.wash, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  connectorText: { fontSize: 11, fontWeight: '600', color: P.muted },
  reportRow: { flexDirection: 'row', alignItems: 'center' },
  reportBtn: {
    backgroundColor: P.wash,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  reportBtnText: { fontSize: 12, fontWeight: '600', color: P.ink },

  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 11, fontWeight: '600' },

  errorBox: { backgroundColor: P.failure, borderRadius: 12, padding: 12, marginBottom: 12 },
});
