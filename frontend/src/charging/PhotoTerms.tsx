import { errorMessage, type Message, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from './api';
import { acceptPhotoTerms } from './photos';
import { P } from '../theme';

export class PhotoTermsDeclined extends Error {
  constructor() { super('Accept the photo guidelines to add photos.'); }
}

const rules: Message[] = [
  'Only photograph the station and its access, or the charger, its connectors, screen, or signage.',
  'Do not include people, faces, license plates, or other private information.',
  'No sexual, violent, hateful, or harassing content. There is no tolerance for objectionable content or abusive users.',
  'Photos are public, checked by an automatic filter, and can be reported. Reported content is reviewed and removed, and authors who break these rules lose upload access.',
  'You can delete your photos at any time.',
];

/**
 * Wraps photo uploads: when the API answers 428, the photo guidelines sheet is shown,
 * acceptance is recorded with POST /account/terms, and the action runs once more.
 */
export function usePhotoTermsGate() {
  const [open, setOpen] = useState(false);
  const pending = useRef<((accepted: boolean) => void) | null>(null);

  async function run<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error) {
      if (!(error instanceof ApiError) || error.status !== 428) throw error;
      const accepted = await new Promise<boolean>(resolve => {
        pending.current = resolve;
        setOpen(true);
      });
      if (!accepted) throw new PhotoTermsDeclined();
      return action();
    }
  }
  function finish(accepted: boolean) {
    setOpen(false);
    pending.current?.(accepted);
    pending.current = null;
  }
  const sheet = <PhotoTermsSheet visible={open} onAccepted={() => finish(true)} onDeclined={() => finish(false)} />;
  return { run, sheet };
}

function PhotoTermsSheet({ visible, onAccepted, onDeclined }: { visible: boolean; onAccepted: () => void; onDeclined: () => void }) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function accept() {
    setSaving(true);
    setError(null);
    try {
      await acceptPhotoTerms();
      onAccepted();
    } catch (cause) {
      setError(cause);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onDeclined}>
      <View style={[styles.root, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">{t("Photo guidelines")}</Text>
          <TouchableOpacity onPress={onDeclined} style={styles.close} accessibilityLabel={t("Close")} accessibilityRole="button">
            <Ionicons name="close" size={20} color={P.ink} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.lead}>{t("Station and charger photos help drivers find the right place to charge. Before you add one, agree to these rules.")}</Text>
          {rules.map(rule => (
            <View key={rule} style={styles.rule}>
              <Ionicons name="checkmark-circle" size={18} color={P.green} />
              <Text style={styles.ruleText}>{t(rule)}</Text>
            </View>
          ))}
        </ScrollView>
        {error != null && <Text style={styles.error} accessibilityRole="alert">{errorMessage(t, error)}</Text>}
        <TouchableOpacity style={styles.primary} onPress={accept} disabled={saving} accessibilityRole="button">
          {saving ? <ActivityIndicator color={P.ink} /> : <Text style={styles.primaryText}>{t("I agree")}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onDeclined} disabled={saving} accessibilityRole="button">
          <Text style={styles.secondaryText}>{t("Not now")}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 18, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: P.ink },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 14, paddingVertical: 12 },
  lead: { fontSize: 15, color: P.muted, lineHeight: 21 },
  rule: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  ruleText: { flex: 1, fontSize: 15, color: P.ink, lineHeight: 21 },
  error: { color: P.failureText, backgroundColor: P.failure, borderRadius: 10, padding: 10, marginBottom: 10 },
  primary: { backgroundColor: P.lime, borderRadius: 999, paddingVertical: 15, alignItems: 'center', minHeight: 50 },
  primaryText: { fontSize: 16, fontWeight: '700', color: P.ink },
  secondary: { paddingVertical: 14, alignItems: 'center' },
  secondaryText: { fontSize: 15, fontWeight: '600', color: P.muted },
});
