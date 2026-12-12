import { errorMessage, localizedError, type Message, type Translate, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, type Charger, useSignedIn } from './api';
import {
  type Photo,
  type PhotoReportReason,
  blockPhotoAuthor,
  deleteChargerPhoto,
  listChargerPhotos,
  photoReportReasons,
  photoStatusNote,
  reportPhoto,
} from './photos';
import { P } from '../theme';

const storyDuration = 5000;

/** Gradient ring with the newest thumbnail and the published photo count. */
export function StoryRing({ charger, onPress }: { charger: Charger; onPress: () => void }) {
  const { t } = useLanguage();
  const count = charger.photoCount ?? 0;
  if (count < 1) return null;
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button"
      accessibilityLabel={t(count === 1 ? 'View {count} photo of {charger}' : 'View {count} photos of {charger}', { count, charger: charger.label })}>
      <LinearGradient colors={[P.lime, '#5FBF6A', P.green]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ring}>
        <View style={styles.ringGap}>
          {charger.latestPhotoThumbnailUrl
            ? <Image source={{ uri: charger.latestPhotoThumbnailUrl }} style={styles.ringImage} />
            : <View style={[styles.ringImage, styles.ringPlaceholder]}><Ionicons name="image-outline" size={18} color={P.muted} /></View>}
        </View>
      </LinearGradient>
      <View style={styles.ringCount}><Text style={styles.ringCountText}>{count}</Text></View>
    </TouchableOpacity>
  );
}

export function StoryViewer({ visible, stationId, charger, onClose, onChanged, onRequireSignIn }: {
  visible: boolean;
  stationId: string;
  charger: Charger | null;
  onClose: () => void;
  onChanged: () => void;
  onRequireSignIn: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>
        {visible && charger && (
          <Viewer stationId={stationId} charger={charger} onClose={onClose} onChanged={onChanged} onRequireSignIn={onRequireSignIn} />
        )}
      </SafeAreaProvider>
    </Modal>
  );
}

type Menu = null | 'actions' | 'reasons';

function Viewer({ stationId, charger, onClose, onChanged, onRequireSignIn }: {
  stationId: string; charger: Charger; onClose: () => void; onChanged: () => void; onRequireSignIn: () => void;
}) {
  const { t, locale } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const signedIn = useSignedIn();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [held, setHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<Menu>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<unknown>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const progressValue = useRef(0);
  const [dragY] = useState(() => new Animated.Value(0));
  const [swipedAway, setSwipedAway] = useState(false);
  const advanceRef = useRef<() => void>(() => undefined);
  useEffect(() => { if (swipedAway) onClose(); }, [swipedAway, onClose]);

  useEffect(() => {
    const id = progress.addListener(({ value }) => { progressValue.current = value; });
    return () => progress.removeListener(id);
  }, [progress]);

  useEffect(() => {
    const controller = new AbortController();
    listChargerPhotos(stationId, charger.id, signedIn, controller.signal)
      .then(list => { setPhotos(list); setLoadError(null); })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error); });
    return () => controller.abort();
  }, [stationId, charger.id, signedIn, attempt]);

  const current = photos?.[Math.min(index, photos.length - 1)];
  const ready = !!current && (loaded || !current.imageUrl);

  function goTo(next: number) {
    progress.stopAnimation();
    progress.setValue(0);
    progressValue.current = 0;
    setImageFailed(false);
    setNotice(null);
    if (!photos || next >= photos.length) { onClose(); return; }
    const target = Math.max(0, next);
    if (target !== index) setLoaded(false);
    setIndex(target);
    setCycle(value => value + 1);
  }

  const paused = held || dragging || menu !== null || busy;
  useEffect(() => { advanceRef.current = () => goTo(index + 1); });
  useEffect(() => {
    if (!ready || paused) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: storyDuration * (1 - progressValue.current),
      easing: Easing.linear,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => { if (finished) advanceRef.current(); });
    return () => animation.stop();
  }, [ready, paused, index, cycle, progress]);

  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) => gesture.dy > 12 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.5,
    onPanResponderGrant: () => setDragging(true),
    onPanResponderMove: (_, gesture) => dragY.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 120 || gesture.vy > 1.2) { setSwipedAway(true); return; }
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(() => setDragging(false));
    },
    onPanResponderTerminate: () => {
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(() => setDragging(false));
    },
  }));

  async function act(action: () => Promise<void>, done: Message) {
    setBusy(true);
    try {
      await action();
      setNotice(localizedError(done));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { onRequireSignIn(); return; }
      setNotice(error);
    } finally {
      setBusy(false);
    }
  }

  function requireSignIn() {
    if (signedIn) return false;
    setMenu(null);
    onRequireSignIn();
    return true;
  }

  function confirmDelete(photo: Photo) {
    setMenu(null);
    setHeld(true);
    Alert.alert(t('Delete this photo?'), t('It will be removed for everyone.'), [
      { text: t('Cancel'), style: 'cancel', onPress: () => setHeld(false) },
      {
        text: t('Delete'), style: 'destructive', onPress: () => {
          setHeld(false);
          void act(async () => {
            await deleteChargerPhoto(stationId, charger.id, photo.id);
            onChanged();
            const rest = (photos ?? []).filter(item => item.id !== photo.id);
            if (!rest.length) { onClose(); return; }
            setPhotos(rest);
            progress.setValue(0);
            progressValue.current = 0;
            setLoaded(false);
            setIndex(value => Math.min(value, rest.length - 1));
          }, 'Photo deleted.');
        },
      },
    ]);
  }

  function confirmBlock(photo: Photo) {
    setMenu(null);
    if (requireSignIn()) return;
    setHeld(true);
    Alert.alert(t('Block this author?'), t('You will no longer see photos from this person. You can unblock them in your account.'), [
      { text: t('Cancel'), style: 'cancel', onPress: () => setHeld(false) },
      {
        text: t('Block'), style: 'destructive', onPress: () => {
          setHeld(false);
          void act(async () => {
            await blockPhotoAuthor(photo.id);
            onChanged();
            const list = await listChargerPhotos(stationId, charger.id, true);
            if (!list.length) { onClose(); return; }
            setPhotos(list);
            progress.setValue(0);
            progressValue.current = 0;
            setLoaded(false);
            setIndex(0);
            setCycle(value => value + 1);
          }, 'Author blocked.');
        },
      },
    ]);
  }

  function sendReport(photo: Photo, reason: PhotoReportReason) {
    setMenu(null);
    void act(() => reportPhoto(photo.id, reason), 'Thanks. Our team will review this photo.');
  }

  const statusNote = current ? photoStatusNote(current.status) : null;
  const opacity = dragY.interpolate({ inputRange: [0, height * 0.5], outputRange: [1, 0.4], extrapolate: 'clamp' });

  return (
    <Animated.View style={[styles.viewer, { opacity, transform: [{ translateY: dragY }] }]} {...pan.panHandlers}>
      {!photos ? (
        <View style={styles.center}>
          {loadError != null ? (
            <>
              <Text style={styles.centerText}>{errorMessage(t, loadError)}</Text>
              <TouchableOpacity style={styles.pill} onPress={() => { setLoadError(null); setAttempt(value => value + 1); }} accessibilityRole="button">
                <Text style={styles.pillText}>{t("Retry")}</Text>
              </TouchableOpacity>
            </>
          ) : <ActivityIndicator color="#fff" />}
        </View>
      ) : !current ? (
        <View style={styles.center}><Text style={styles.centerText}>{t("No photos yet.")}</Text></View>
      ) : (
        <Pressable
          style={StyleSheet.absoluteFill}
          delayLongPress={220}
          onLongPress={() => setHeld(true)}
          onPressOut={() => setHeld(false)}
          onPress={event => goTo(event.nativeEvent.locationX < width * 0.33 ? index - 1 : index + 1)}
          accessibilityLabel={t('Photo {number} of {total}. Tap the right side for the next photo, the left side for the previous one.', { number: index + 1, total: photos.length })}
        >
          {current.imageUrl ? (
            <Image
              key={current.id}
              source={{ uri: current.imageUrl }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              onLoad={() => setLoaded(true)}
              onError={() => { setImageFailed(true); setLoaded(true); }}
            />
          ) : (
            <View style={styles.center}><Text style={styles.centerText}>{t("This photo is still processing.")}</Text></View>
          )}
          {!ready && <ActivityIndicator color="#fff" style={styles.spinner} />}
          {imageFailed && <View style={styles.center}><Text style={styles.centerText}>{t("This photo could not load.")}</Text></View>}
        </Pressable>
      )}

      <View style={[styles.header, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {photos && photos.length > 0 && (
          <View style={styles.bars}>
            {photos.map((photo, i) => (
              <View key={photo.id} style={styles.bar}>
                {i < index ? <View style={[styles.barFill, { width: '100%' }]} /> : i === index ? (
                  <Animated.View style={[styles.barFill, {
                    width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                  }]} />
                ) : null}
              </View>
            ))}
          </View>
        )}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>{charger.label}</Text>
            {current && <Text style={styles.headerMeta}>{relativeTime(current.createdAt, t, locale)}{current.mine ? ' · ' + t('Your photo') : ''}</Text>}
          </View>
          {current && (
            <TouchableOpacity style={styles.headerBtn} onPress={() => setMenu('actions')} accessibilityRole="button" accessibilityLabel={t("Photo options")}>
              <Ionicons name="ellipsis-horizontal" size={22} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.headerBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("Close photos")}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
        </View>
        {statusNote && <Text style={styles.statusNote}>{t(statusNote)}</Text>}
      </View>

      {(notice != null || busy) && (
        <View style={[styles.notice, { bottom: insets.bottom + 24 }]} accessibilityLiveRegion="polite">
          {busy ? <ActivityIndicator color={P.ink} /> : <Text style={styles.noticeText}>{errorMessage(t, notice)}</Text>}
        </View>
      )}

      {menu && current && (
        <Pressable style={styles.menuBackdrop} onPress={() => setMenu(null)} accessibilityLabel={t("Close options")}>
          <Pressable style={[styles.menuSheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => undefined}>
            {menu === 'actions' ? (
              current.mine ? (
                <MenuItem icon="trash-outline" label={t("Delete photo")} destructive onPress={() => confirmDelete(current)} />
              ) : (
                <>
                  <MenuItem icon="flag-outline" label={t("Report photo")} onPress={() => { if (!requireSignIn()) setMenu('reasons'); }} />
                  <MenuItem icon="person-remove-outline" label={t("Block author")} destructive onPress={() => confirmBlock(current)} />
                </>
              )
            ) : (
              <>
                <Text style={styles.menuTitle}>{t("Why are you reporting this photo?")}</Text>
                {photoReportReasons.map(reason => (
                  <MenuItem key={reason.value} label={t(reason.label)} onPress={() => sendReport(current, reason.value)} />
                ))}
              </>
            )}
            <MenuItem label={t("Cancel")} onPress={() => setMenu(null)} />
          </Pressable>
        </Pressable>
      )}
    </Animated.View>
  );
}

function MenuItem({ icon, label, destructive = false, onPress }: {
  icon?: React.ComponentProps<typeof Ionicons>['name']; label: string; destructive?: boolean; onPress: () => void;
}) {
  const color = destructive ? P.failureText : P.ink;
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress} accessibilityRole="button">
      {icon && <Ionicons name={icon} size={20} color={color} />}
      <Text style={[styles.menuItemText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function relativeTime(iso: string, t: Translate, locale: string) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 1) return t('Just now');
  if (minutes < 60) return t('{count} min ago', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t(hours === 1 ? '{count} hour ago' : '{count} hours ago', { count: hours });
  const days = Math.round(hours / 24);
  if (days < 30) return t(days === 1 ? '{count} day ago' : '{count} days ago', { count: days });
  return new Date(time).toLocaleDateString(locale);
}

const styles = StyleSheet.create({
  ring: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  ringGap: { width: 51, height: 51, borderRadius: 26, backgroundColor: P.surface, alignItems: 'center', justifyContent: 'center' },
  ringImage: { width: 46, height: 46, borderRadius: 23, backgroundColor: P.wash },
  ringPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  ringCount: {
    position: 'absolute', right: -4, bottom: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5,
    backgroundColor: P.green, borderWidth: 2, borderColor: P.surface, alignItems: 'center', justifyContent: 'center',
  },
  ringCountText: { color: '#fff', fontSize: 10, fontWeight: '800' },

  viewer: { flex: 1, backgroundColor: '#000' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  centerText: { color: '#fff', fontSize: 15, textAlign: 'center' },
  spinner: { position: 'absolute', alignSelf: 'center', top: '50%' },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', paddingHorizontal: 20, paddingVertical: 12 },
  pillText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  header: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 10 },
  bars: { flexDirection: 'row', gap: 4, marginBottom: 10 },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#fff' },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6 },
  headerTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  headerMeta: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 2 },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  statusNote: {
    alignSelf: 'flex-start', marginTop: 8, marginLeft: 6, color: P.ink, backgroundColor: P.occupied,
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, fontWeight: '600', overflow: 'hidden',
  },
  notice: { position: 'absolute', alignSelf: 'center', backgroundColor: P.surface, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, minHeight: 40, justifyContent: 'center' },
  noticeText: { color: P.ink, fontSize: 14, fontWeight: '600' },
  menuBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  menuSheet: { backgroundColor: P.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingHorizontal: 8 },
  menuTitle: { fontSize: 15, fontWeight: '700', color: P.ink, paddingHorizontal: 14, paddingVertical: 10 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14 },
  menuItemText: { fontSize: 16, fontWeight: '600' },
});
