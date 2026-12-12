import { type Message, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, type CameraType, type FlashMode, useCameraPermissions } from 'expo-camera';
import { launchImageLibraryAsync } from 'expo-image-picker';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { type PreparedImage, prepareImage } from './photos';
import { P } from '../theme';

interface Shot { uri: string; width: number; height: number }

const flashCycle: FlashMode[] = ['off', 'auto', 'on'];
const flashIcon = { off: 'flash-off', auto: 'flash-outline', on: 'flash', screen: 'flash' } as const;
const flashLabel = { off: 'Flash off', auto: 'Flash auto', on: 'Flash on', screen: 'Flash on' } as const;

/**
 * Full-screen camera that opens immediately (rear camera) with shutter, flip, flash, torch,
 * a library shortcut, and a Retake / Use photo preview. The chosen image is re-encoded before it is returned.
 */
export default function PhotoCapture({ visible, onClose, onCaptured }: {
  visible: boolean;
  onClose: () => void;
  onCaptured: (image: PreparedImage) => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      {/* Modals render outside the root provider on Android, so insets are provided again here. */}
      <SafeAreaProvider>
        {visible && <CaptureContent onClose={onClose} onCaptured={onCaptured} />}
      </SafeAreaProvider>
    </Modal>
  );
}

function CaptureContent({ onClose, onCaptured }: { onClose: () => void; onCaptured: (image: PreparedImage) => void }) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  // Asks right away so the camera opens immediately; the system prompt shows the configured purpose string.
  const [permission, requestPermission] = useCameraPermissions({ request: true });
  const camera = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [mountFailed, setMountFailed] = useState(false);

  async function takePicture() {
    if (!camera.current || !ready || shooting) return;
    setShooting(true);
    setError(null);
    try {
      const picture = await camera.current.takePictureAsync({ quality: 1, exif: false });
      setShot({ uri: picture.uri, width: picture.width, height: picture.height });
      setTorch(false);
    } catch {
      setError('The photo could not be taken. Try again.');
    } finally {
      setShooting(false);
    }
  }

  async function pickFromLibrary() {
    setError(null);
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false, allowsMultipleSelection: false });
      const asset = result.canceled ? undefined : result.assets[0];
      if (asset) setShot({ uri: asset.uri, width: asset.width, height: asset.height });
    } catch {
      setError('Your photo library could not be opened.');
    }
  }

  async function usePhoto() {
    if (!shot || preparing) return;
    setPreparing(true);
    setError(null);
    try {
      onCaptured(await prepareImage(shot.uri, shot.width, shot.height));
    } catch {
      setError('The photo could not be prepared. Try another photo.');
    } finally {
      setPreparing(false);
    }
  }

  const topBar = (
    <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
      <RoundButton icon="close" label={t("Close camera")} onPress={onClose} />
      {!shot && permission?.granted && !mountFailed && (
        <View style={styles.topRight}>
          {facing === 'back' && (
            <RoundButton icon={torch ? 'flashlight' : 'flashlight-outline'} label={t(torch ? 'Turn torch off' : 'Turn torch on')}
              active={torch} onPress={() => setTorch(value => !value)} />
          )}
          <RoundButton icon={flashIcon[flash]} label={t(flashLabel[flash])} active={flash !== 'off'}
            onPress={() => setFlash(current => flashCycle[(flashCycle.indexOf(current) + 1) % flashCycle.length])} />
        </View>
      )}
    </View>
  );

  if (shot) {
    return (
      <View style={styles.root}>
        <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={t("Photo preview")} />
        {topBar}
        <View style={[styles.previewBar, { paddingBottom: insets.bottom + 18 }]}>
          {error && <Text style={styles.error} accessibilityRole="alert">{t(error)}</Text>}
          <View style={styles.previewButtons}>
            <TouchableOpacity style={styles.retake} onPress={() => { setShot(null); setError(null); }} disabled={preparing}
              accessibilityRole="button">
              <Text style={styles.retakeText}>{t("Retake")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.use} onPress={usePhoto} disabled={preparing} accessibilityRole="button">
              {preparing ? <ActivityIndicator color={P.ink} /> : <Text style={styles.useText}>{t("Use photo")}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  if (!permission) {
    return <View style={[styles.root, styles.center]}><ActivityIndicator color="#fff" /></View>;
  }

  if (!permission.granted || mountFailed) {
    const blocked = !permission.granted && !permission.canAskAgain;
    return (
      <View style={styles.root}>
        {topBar}
        <View style={[styles.center, styles.permission]}>
          <Ionicons name="camera-outline" size={44} color="#fff" />
          <Text style={styles.permissionTitle}>{t(mountFailed ? 'Camera unavailable' : 'Show what the station or charger looks like')}</Text>
          <Text style={styles.permissionText}>
            {mountFailed
              ? t('The camera could not start.')
              : blocked
                ? t('Camera access is turned off for Plugi. You can turn it on in Settings, or choose a photo from your library instead.')
                : t('Plugi uses the camera only when you choose Add photo. You can also choose a photo from your library.')}
          </Text>
          {!mountFailed && (
            <TouchableOpacity style={[styles.use, styles.stacked]} accessibilityRole="button"
              onPress={() => { if (blocked) void Linking.openSettings(); else void requestPermission(); }}>
              <Text style={styles.useText}>{t(blocked ? 'Open Settings' : 'Allow camera')}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[styles.retake, styles.stacked]} onPress={pickFromLibrary} accessibilityRole="button">
            <Text style={styles.retakeText}>{t("Choose from library")}</Text>
          </TouchableOpacity>
          {error && <Text style={styles.error} accessibilityRole="alert">{t(error)}</Text>}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing={facing}
        flash={flash}
        enableTorch={torch && facing === 'back'}
        mode="picture"
        onCameraReady={() => setReady(true)}
        onMountError={() => setMountFailed(true)}
      />
      {topBar}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 24 }]}>
        {error && <Text style={styles.error} accessibilityRole="alert">{t(error)}</Text>}
        <View style={styles.controls}>
          <TouchableOpacity style={styles.gallery} onPress={pickFromLibrary} accessibilityRole="button"
            accessibilityLabel={t("Choose from library")}>
            <Ionicons name="images" size={22} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.shutter} onPress={takePicture} disabled={!ready || shooting}
            accessibilityRole="button" accessibilityLabel={t("Take photo")}>
            <View style={[styles.shutterInner, (!ready || shooting) && { opacity: 0.6 }]} />
          </TouchableOpacity>
          <RoundButton icon="camera-reverse-outline" label={t("Switch camera")} large
            onPress={() => { setFacing(value => value === 'back' ? 'front' : 'back'); setReady(false); }} />
        </View>
      </View>
    </View>
  );
}

function RoundButton({ icon, label, onPress, active = false, large = false }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; active?: boolean; large?: boolean;
}) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={[styles.round, large && styles.roundLarge, active && styles.roundActive]}>
      <Ionicons name={icon} size={large ? 24 : 20} color={active ? P.ink : '#fff'} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, zIndex: 2 },
  topRight: { flexDirection: 'row', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  roundLarge: { width: 52, height: 52, borderRadius: 26 },
  roundActive: { backgroundColor: P.lime },
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 28, gap: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gallery: {
    width: 52, height: 52, borderRadius: 12, borderWidth: 2, borderColor: '#fff',
    backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' },
  previewBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 16, gap: 12, backgroundColor: 'rgba(0,0,0,0.5)' },
  previewButtons: { flexDirection: 'row', gap: 12 },
  retake: { flex: 1, minHeight: 50, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  retakeText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  use: { flex: 1, minHeight: 50, borderRadius: 999, backgroundColor: P.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  useText: { color: P.ink, fontSize: 16, fontWeight: '700' },
  stacked: { flex: 0, alignSelf: 'stretch' },
  permission: { paddingHorizontal: 32, gap: 16 },
  permissionTitle: { color: '#fff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  permissionText: { color: 'rgba(255,255,255,0.8)', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  error: { color: '#fff', backgroundColor: 'rgba(116,52,33,0.9)', borderRadius: 10, padding: 10, textAlign: 'center', alignSelf: 'stretch' },
});
