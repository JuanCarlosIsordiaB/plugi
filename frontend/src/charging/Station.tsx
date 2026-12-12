import { connectorLabel } from '../i18n/connectorLabels';
import { errorMessage, localizedError, type Message, type Translate, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, Region } from 'react-native-maps';
import { ApiError, type Charger, type StationDetail, request, useSignedIn } from './api';
import PhotoCapture from './PhotoCapture';
import { StoryRing, StoryViewer } from './PhotoStories';
import { PhotoTermsDeclined, usePhotoTermsGate } from './PhotoTerms';
import { type PhotoSubject, type PreparedImage, photoError, uploadPhoto } from './photos';
import { isFavorite, toggleFavorite, useFavoriteIds } from './favorites';
import { P } from '../theme';

type Status = 'available' | 'occupied' | 'out_of_service' | 'unreported';

function statusColors(status: Status): { text: string; bg: string } {
  if (status === 'available') return { text: P.green, bg: P.available };
  if (status === 'occupied') return { text: P.occupiedText, bg: P.occupied };
  if (status === 'out_of_service') return { text: P.failureText, bg: P.failure };
  return { text: P.muted, bg: P.wash };
}

function statusLabel(t: Translate, status: Status): string {
  if (status === 'available') return t('Available');
  if (status === 'occupied') return t('Occupied');
  if (status === 'out_of_service') return t('Out of service');
  return t('No reports');
}

function StatusChip({ status, label }: { status: Status; label?: string }) {
  const { t } = useLanguage();
  const c = statusColors(status);
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.text }]}>{label ?? statusLabel(t, status)}</Text>
    </View>
  );
}

function ConnectorTag({ type }: { type: string }) {
  const { language } = useLanguage();
  return (
    <View style={styles.connectorTag}>
      <Text style={styles.connectorText}>{connectorLabel(language, type, type)}</Text>
    </View>
  );
}

export default function Station() {
  const { t } = useLanguage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isSignedIn = useSignedIn();
  useFavoriteIds();

  const [detail, setDetail] = useState<StationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [favError, setFavError] = useState<unknown>(null);

  const terms = usePhotoTermsGate();
  const [viewing, setViewing] = useState<PhotoSubject | null>(null);
  const [capturing, setCapturing] = useState<PhotoSubject | null>(null);
  const [uploading, setUploading] = useState<PhotoSubject | null>(null);
  const [photoMessage, setPhotoMessage] = useState<{ chargerId: string | null; message: unknown; error: boolean } | null>(null);

  const fav = detail ? isFavorite(detail.id) : false;

  // Loads on focus so counts and photo rings refresh after reporting or signing in.
  const load = useCallback(() => {
    if (!id) return;
    const controller = new AbortController();
    request<StationDetail>(`/stations/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(d => { setDetail(d); setError(null); setLoading(false); })
      .catch(e => { if (!controller.signal.aborted) { setError(e); setLoading(false); } });
    return () => controller.abort();
  }, [id]);
  useFocusEffect(load);
  const reload = () => { load(); };

  const addPhoto = (subject: PhotoSubject) => {
    if (!isSignedIn) { router.push('/login'); return; }
    setPhotoMessage(null);
    setCapturing(subject);
  };

  const upload = async (subject: PhotoSubject, image: PreparedImage) => {
    if (!detail) return;
    setUploading(subject);
    try {
      const photo = await terms.run(() => uploadPhoto(detail.id, subject.chargerId, image));
      const text: Message = photo.status === 'published' ? 'Photo added.'
        : photo.status === 'held' ? 'Photo uploaded. It will appear after review.'
          : 'This photo did not pass the content filter and was not published.';
      setPhotoMessage({ chargerId: subject.chargerId, message: localizedError(text), error: photo.status === 'blocked' });
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) { router.push('/login'); return; }
      if (cause instanceof PhotoTermsDeclined) return;
      setPhotoMessage({ chargerId: subject.chargerId, message: photoError(cause), error: true });
    } finally {
      setUploading(null);
    }
  };

  const handleFavorite = async () => {
    if (!detail) return;
    if (!isSignedIn) { router.push('/login'); return; }
    setFavError(null);
    try { await toggleFavorite(detail.id); }
    catch (e) { setFavError(e); }
  };

  const stationUploading = uploading !== null && uploading.chargerId === null;
  const stationMessage = photoMessage?.chargerId === null ? photoMessage : null;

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
    <View style={styles.root}>
      {/* Nav bar */}
      <View style={styles.navBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={16} color={P.green} />
          <Text style={styles.backText}>{t("Back")}</Text>
        </TouchableOpacity>
        <View style={styles.navRight}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => { setLoading(true); setError(null); reload(); }} accessibilityRole="button" accessibilityLabel={t("Refresh")}>
            <Ionicons name="refresh" size={18} color={P.ink} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t(fav ? "Remove saved station" : "Save station")} style={styles.iconBtn} onPress={handleFavorite}>
            <Ionicons name={fav ? 'heart' : 'heart-outline'} size={18} color={fav ? 'red' : P.muted} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.divider} />

      {loading ? (
        <ActivityIndicator color={P.green} style={{ marginTop: 40 }} />
      ) : error != null ? (
        <View style={[styles.errorBox, { margin: 20 }]}>
          <Text style={{ color: P.failureText }}>{errorMessage(t, error)}</Text>
        </View>
      ) : detail ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Heading */}
          <View style={styles.heading}>
            <StoryRing label={detail.name} count={detail.photoCount} thumbnailUrl={detail.latestPhotoThumbnailUrl}
              onPress={() => setViewing({ chargerId: null, label: detail.name })} />
            <View style={{ flex: 1 }}>
              <Text style={styles.stationName}>{detail.name}</Text>
              <Text style={styles.stationAddress}>{detail.address}</Text>
            </View>
          </View>

          {/* Availability pills */}
          {availableCounts && (
            <View style={styles.pillRow}>
              {availableCounts.available > 0 && <StatusChip status="available" label={t(availableCounts.available === 1 ? '1 available' : '{count} available', { count: availableCounts.available })} />}
              {availableCounts.occupied > 0 && <StatusChip status="occupied" label={t(availableCounts.occupied === 1 ? '1 occupied' : '{count} occupied', { count: availableCounts.occupied })} />}
              {availableCounts.out_of_service > 0 && <StatusChip status="out_of_service" label={t("Out of service")} />}
              {availableCounts.unreported > 0 && availableCounts.available === 0 && availableCounts.occupied === 0 && (
                <StatusChip status="unreported" label={t("No reports")} />
              )}
            </View>
          )}

          {/* Station photo */}
          {stationMessage && (
            <Text style={[styles.photoMessage, stationMessage.error && styles.photoMessageError]} accessibilityLiveRegion="polite">{errorMessage(t, stationMessage.message)}</Text>
          )}
          <TouchableOpacity style={[styles.reportBtn, styles.photoBtn, styles.stationPhotoBtn]} disabled={stationUploading}
            onPress={() => addPhoto({ chargerId: null, label: detail.name })} accessibilityRole="button"
            accessibilityLabel={t('Add photo of {name}', { name: detail.name })}>
            {stationUploading ? <ActivityIndicator color={P.green} /> : (
              <>
                <Ionicons name="camera-outline" size={16} color={P.green} />
                <Text style={[styles.reportBtnText, { color: P.green }]}>{t("Add photo")}</Text>
              </>
            )}
          </TouchableOpacity>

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
          {favError != null && (
            <View style={styles.errorBox}>
              <Text style={{ color: P.failureText, fontSize: 13 }}>{errorMessage(t, favError)}</Text>
            </View>
          )}

          {/* Chargers */}
          <View style={styles.chargersSection}>
            <View style={styles.chargersSectionHeader}>
              <Text style={styles.sectionTitle}>{t("Chargers")}</Text>
              <StatusChip status={detail.counts.available > 0 ? 'available' : detail.counts.occupied > 0 ? 'occupied' : 'unreported'} />
            </View>

            {detail.chargers.length === 0 ? (
              <Text style={{ color: P.muted, fontSize: 14, marginTop: 8 }}>{t("No chargers listed.")}</Text>
            ) : (
              detail.chargers.map((charger, i) => (
                <ChargerCard
                  key={charger.id}
                  charger={charger}
                  number={i + 1}
                  uploading={uploading?.chargerId === charger.id}
                  message={photoMessage?.chargerId === charger.id ? photoMessage : null}
                  onReport={() => router.push({ pathname: '/stations/[id]/report', params: { id: detail.id, charger: charger.id } })}
                  onAddPhoto={() => addPhoto({ chargerId: charger.id, label: charger.label })}
                  onViewPhotos={() => setViewing({ chargerId: charger.id, label: charger.label })}
                />
              ))
            )}
          </View>
        </ScrollView>
      ) : null}

      {detail && (
        <StoryViewer
          visible={!!viewing}
          stationId={detail.id}
          subject={viewing}
          onClose={() => setViewing(null)}
          onChanged={reload}
          onRequireSignIn={() => { setViewing(null); router.push('/login'); }}
        />
      )}
      <PhotoCapture
        visible={!!capturing}
        onClose={() => setCapturing(null)}
        onCaptured={image => {
          const target = capturing;
          setCapturing(null);
          if (target) void upload(target, image);
        }}
      />
      {terms.sheet}
    </View>
  );
}

function ChargerCard({ charger, number, uploading, message, onReport, onAddPhoto, onViewPhotos }: {
  charger: Charger;
  number: number;
  uploading: boolean;
  message: { message: unknown; error: boolean } | null;
  onReport: () => void;
  onAddPhoto: () => void;
  onViewPhotos: () => void;
}) {
  const { t } = useLanguage();
  const c = statusColors(charger.status as Status);
  return (
    <View style={[styles.chargerCard, { borderColor: P.line }]}>
      <View style={styles.chargerTop}>
        <StoryRing label={charger.label} count={charger.photoCount} thumbnailUrl={charger.latestPhotoThumbnailUrl} onPress={onViewPhotos} />
        {charger.latitude && (
          <View style={styles.pinBadge}>
            <Text style={styles.pinText}>{number}</Text>
          </View>
        )}
        <Text style={styles.chargerLabel} numberOfLines={1}>{charger.label}</Text>
        <View style={{ flex: 1 }} />
        <View style={[styles.chip, { backgroundColor: c.bg }]}>
          <Text style={[styles.chipText, { color: c.text }]}>{statusLabel(t, charger.status as Status)}</Text>
        </View>
      </View>
      {charger.connectorTypes.length > 0 && (
        <View style={styles.connectorRow}>
          {charger.connectorTypes.map(t => <ConnectorTag key={t} type={t} />)}
        </View>
      )}
      {message && (
        <Text style={[styles.photoMessage, message.error && styles.photoMessageError]} accessibilityLiveRegion="polite">{errorMessage(t, message.message)}</Text>
      )}
      <View style={styles.cardActions}>
        <TouchableOpacity style={[styles.reportBtn, { flex: 1 }]} onPress={onReport} accessibilityRole="button"
          accessibilityLabel={t('Report status for {charger}', { charger: charger.label })}>
          <Text style={styles.reportBtnText}>{t("Report status")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.reportBtn, styles.photoBtn]} onPress={onAddPhoto} disabled={uploading} accessibilityRole="button"
          accessibilityLabel={t('Add photo of {name}', { name: charger.label })}>
          {uploading ? <ActivityIndicator color={P.green} /> : (
            <>
              <Ionicons name="camera-outline" size={16} color={P.green} />
              <Text style={[styles.reportBtnText, { color: P.green }]}>{t("Add photo")}</Text>
            </>
          )}
        </TouchableOpacity>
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
  stationAddress: { fontSize: 14, color: P.muted },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 20 },

  miniMap: { height: 200, borderRadius: 16, overflow: 'hidden', marginBottom: 20 },

  chargersSection: { gap: 10 },
  chargersSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: P.ink },

  chargerCard: {
    backgroundColor: P.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    shadowColor: P.ink,
    shadowOpacity: 0.07,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  chargerTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  pinBadge: { backgroundColor: P.lime, borderRadius: 999, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  pinText: { fontSize: 10, fontWeight: '800', color: P.ink },
  chargerLabel: { fontSize: 15, fontWeight: '700', color: P.ink, flex: 1 },
  connectorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  connectorTag: { backgroundColor: P.wash, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  connectorText: { fontSize: 12, fontWeight: '600', color: P.ink },
  reportBtn: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.line,
    paddingVertical: 10,
    alignItems: 'center',
  },
  cardActions: { flexDirection: 'row', gap: 8 },
  photoBtn: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, justifyContent: 'center', minWidth: 120 },
  stationPhotoBtn: { alignSelf: 'flex-start', marginBottom: 20, minHeight: 44, alignItems: 'center' },
  photoMessage: { fontSize: 13, color: P.green, backgroundColor: P.available, borderRadius: 10, padding: 10, marginBottom: 10 },
  photoMessageError: { color: P.failureText, backgroundColor: P.failure },
  reportBtnText: { fontSize: 14, fontWeight: '600', color: P.muted },

  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 11, fontWeight: '600' },

  errorBox: { backgroundColor: P.failure, borderRadius: 12, padding: 12, marginBottom: 12 },
});
