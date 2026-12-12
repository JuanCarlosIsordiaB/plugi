import { errorMessage, localizedError, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ApiError,
  type Charger,
  type ReportStatus,
  type StationDetail,
  defaultReportDuration,
  isReportStatus,
  maxReportDuration,
  parseReportDuration,
  reportStatuses,
  request,
  statusLabels,
  submitReport,
  useSignedIn,
} from './api';
import PhotoCapture from './PhotoCapture';
import { PhotoTermsDeclined, usePhotoTermsGate } from './PhotoTerms';
import { type PreparedImage, photoError, uploadChargerPhoto } from './photos';
import { P } from '../theme';

const durationPresets = [15, defaultReportDuration, 60, 120];
const statusIcons = { available: 'checkmark-circle', occupied: 'time', out_of_service: 'remove-circle' } as const;

export default function Report() {
  const { id, charger: chargerId, status } = useLocalSearchParams<{ id: string; charger?: string; status?: string }>();
  const { t } = useLanguage();
  const [detail, setDetail] = useState<StationDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    request<StationDetail>('/stations/' + encodeURIComponent(id), { signal: controller.signal })
      .then(setDetail)
      .catch(cause => { if (!controller.signal.aborted) setError(cause); });
    return () => controller.abort();
  }, [id, attempt]);

  const charger = detail?.chargers.find(item => item.id === chargerId);

  return (
    <View style={styles.root}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={t("Close report")}>
          <Ionicons name="close" size={20} color={P.green} />
          <Text style={styles.backText}>{t("Cancel")}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.divider} />
      {!detail ? (
        error != null ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMessage(t, error)}</Text>
            <TouchableOpacity onPress={() => { setError(null); setAttempt(value => value + 1); }} accessibilityRole="button">
              <Text style={styles.link}>{t("Retry")}</Text>
            </TouchableOpacity>
          </View>
        ) : <ActivityIndicator color={P.green} style={{ marginTop: 40 }} />
      ) : !charger ? (
        <View style={styles.errorBox}><Text style={styles.errorText}>{t("This charger is unavailable.")}</Text></View>
      ) : (
        <ReportForm stationId={detail.id} stationName={detail.name} charger={charger} initialStatus={status} />
      )}
    </View>
  );
}

function ReportForm({ stationId, stationName, charger, initialStatus }: {
  stationId: string; stationName: string; charger: Charger; initialStatus?: string;
}) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const signedIn = useSignedIn();
  const terms = usePhotoTermsGate();
  const [choice, setChoice] = useState<ReportStatus>(isReportStatus(initialStatus) ? initialStatus : 'available');
  const [duration, setDuration] = useState(String(defaultReportDuration));
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [uploadedPhotoId, setUploadedPhotoId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pending, setPending] = useState<null | 'photo' | 'report'>(null);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);

  async function submit() {
    if (busy.current) return;
    const minutes = choice === 'occupied' ? parseReportDuration(duration) : undefined;
    if (choice === 'occupied' && minutes === undefined) {
      setError(new Error(t('Enter a whole number of minutes from 1 to {max}.', { max: maxReportDuration })));
      return;
    }
    if (!signedIn) { router.push('/login'); return; }
    busy.current = true;
    setError(null);
    try {
      let photoId = uploadedPhotoId ?? undefined;
      if (photo && !photoId) {
        setPending('photo');
        const uploaded = await terms.run(() => uploadChargerPhoto(stationId, charger.id, photo));
        if (uploaded.status === 'blocked') {
          setPhoto(null);
          throw localizedError('This photo did not pass the content filter, so it was not attached. Submit without it or take another photo.');
        }
        photoId = uploaded.id;
        setUploadedPhotoId(uploaded.id);
      }
      setPending('report');
      await submitReport(stationId, charger.id, choice, minutes, photoId);
      router.back();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) { router.push('/login'); return; }
      if (cause instanceof PhotoTermsDeclined) setError(localizedError('Accept the photo guidelines, or remove the photo to submit without it.'));
      else setError(photoError(cause));
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">{t("Report status")}</Text>
        <Text style={styles.subtitle}>{charger.label} · {stationName}</Text>

        <Text style={styles.sectionLabel}>{t("What is the status?")}</Text>
        <View style={styles.options} accessibilityRole="radiogroup">
          {reportStatuses.map(value => {
            const selected = choice === value;
            return (
              <TouchableOpacity key={value} style={[styles.option, selected && styles.optionSelected]} disabled={!!pending}
                onPress={() => { setChoice(value); setError(null); }}
                accessibilityRole="radio" accessibilityState={{ checked: selected }}>
                <Ionicons name={statusIcons[value]} size={20} color={selected ? P.green : P.muted} />
                <Text style={[styles.optionText, selected && { color: P.ink }]}>{t(statusLabels[value])}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {choice === 'occupied' && (
          <>
            <Text style={styles.sectionLabel}>{t("Estimated time remaining")}</Text>
            <View style={styles.presets}>
              {durationPresets.map(minutes => {
                const selected = parseReportDuration(duration) === minutes;
                return (
                  <TouchableOpacity key={minutes} style={[styles.preset, selected && styles.presetSelected]}
                    onPress={() => { setDuration(String(minutes)); setError(null); }} disabled={!!pending}
                    accessibilityRole="button" accessibilityState={{ selected }}>
                    <Text style={styles.presetText}>{minutes} min</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput style={styles.input} value={duration} onChangeText={value => { setDuration(value); setError(null); }}
              keyboardType="number-pad" maxLength={3} editable={!pending} accessibilityLabel={t("Minutes remaining")} />
          </>
        )}

        <Text style={styles.sectionLabel}>{t("Photo (optional)")}</Text>
        {photo ? (
          <View style={styles.photoRow}>
            <Image source={{ uri: photo.uri }} style={styles.photoThumb} accessibilityLabel={t("Selected charger photo")} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.photoNote}>{t(uploadedPhotoId ? 'Photo uploaded.' : 'Photo attached. Location data is removed before upload.')}</Text>
              {!uploadedPhotoId && (
                <TouchableOpacity onPress={() => setPhoto(null)} disabled={!!pending} accessibilityRole="button">
                  <Text style={styles.link}>{t("Remove photo")}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <TouchableOpacity style={styles.addPhoto} onPress={() => setCameraOpen(true)} disabled={!!pending} accessibilityRole="button">
            <Ionicons name="camera-outline" size={20} color={P.green} />
            <Text style={styles.addPhotoText}>{t("Add photo")}</Text>
          </TouchableOpacity>
        )}

        {error != null && <Text style={styles.formError} accessibilityRole="alert">{errorMessage(t, error)}</Text>}
        {!signedIn && <Text style={styles.hint}>{t("You will be asked to sign in before the report is sent.")}</Text>}

        <TouchableOpacity style={[styles.submit, !!pending && { opacity: 0.7 }]} onPress={submit} disabled={!!pending} accessibilityRole="button">
          {pending ? (
            <View style={styles.pendingRow}>
              <ActivityIndicator color={P.ink} />
              <Text style={styles.submitText}>{t(pending === 'photo' ? 'Uploading photo…' : 'Submitting…')}</Text>
            </View>
          ) : <Text style={styles.submitText}>{t("Submit report")}</Text>}
        </TouchableOpacity>
      </ScrollView>
      <PhotoCapture visible={cameraOpen} onClose={() => setCameraOpen(false)}
        onCaptured={image => { setCameraOpen(false); setPhoto(image); setUploadedPhotoId(null); setError(null); }} />
      {terms.sheet}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  navBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  backText: { fontSize: 14, fontWeight: '600', color: P.green },
  divider: { height: 0.5, backgroundColor: P.line },
  scroll: { padding: 20 },
  title: { fontSize: 24, fontWeight: '800', color: P.ink },
  subtitle: { fontSize: 14, color: P.muted, marginTop: 4, marginBottom: 20 },
  sectionLabel: { fontSize: 13, fontWeight: '700', color: P.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 8, marginBottom: 10 },
  options: { gap: 8, marginBottom: 12 },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, borderWidth: 1,
    borderColor: P.line, backgroundColor: P.surface, paddingHorizontal: 14,
  },
  optionSelected: { borderColor: P.green, backgroundColor: P.available },
  optionText: { fontSize: 16, fontWeight: '600', color: P.muted },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  preset: { borderRadius: 999, borderWidth: 1, borderColor: P.line, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  presetSelected: { borderColor: P.green, backgroundColor: P.available },
  presetText: { fontSize: 14, fontWeight: '600', color: P.ink },
  input: {
    borderWidth: 1, borderColor: P.line, borderRadius: 12, backgroundColor: P.surface, paddingHorizontal: 14,
    minHeight: 48, fontSize: 16, color: P.ink, marginBottom: 12,
  },
  addPhoto: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 14,
    borderWidth: 1, borderStyle: 'dashed', borderColor: P.green, marginBottom: 16,
  },
  addPhotoText: { fontSize: 15, fontWeight: '700', color: P.green },
  photoRow: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 16 },
  photoThumb: { width: 72, height: 72, borderRadius: 12, backgroundColor: P.wash },
  photoNote: { fontSize: 13, color: P.muted },
  link: { fontSize: 14, fontWeight: '700', color: P.green },
  hint: { fontSize: 13, color: P.muted, marginBottom: 12 },
  formError: { color: P.failureText, backgroundColor: P.failure, borderRadius: 12, padding: 12, marginBottom: 12 },
  submit: { backgroundColor: P.lime, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 16, fontWeight: '700', color: P.ink },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  errorBox: { backgroundColor: P.failure, borderRadius: 12, padding: 14, margin: 20, gap: 8 },
  errorText: { color: P.failureText },
});
