import { errorMessage, useLanguage } from '../i18n/language';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { signOut, useSignedIn } from './api';
import Auth from './Auth';
import SettingsButton from '../i18n/SettingsButton';
import { P } from '../theme';

export default function Account() {
  const { t } = useLanguage();
  const isSignedIn = useSignedIn();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function returnToPreviousScreen() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <View style={styles.root}>
      <View style={styles.navBar}>
        <TouchableOpacity accessibilityRole="button" onPress={returnToPreviousScreen} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={16} color={P.green} />
          <Text style={styles.backText}>{t("Back")}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.divider} />

      {isSignedIn ? <View style={styles.body}>
        <View style={styles.brandMark}>
          <Ionicons name="person" size={28} color={P.surface} />
        </View>
        <Text style={styles.title}>{t("Your account")}</Text>

        <SettingsButton />
        <TouchableOpacity
          style={styles.signOutBtn}
          onPress={async () => {
            setSigningOut(true);
            setError(null);
            try { await signOut(); }
            catch (cause) { setError(cause); }
            finally { setSigningOut(false); }
          }}
          disabled={signingOut}
        >
          <Text style={styles.signOutText}>{signingOut ? t("Signing out…") : t("Sign out")}</Text>
        </TouchableOpacity>
        {error != null && <Text accessibilityRole="alert" style={styles.error}>{errorMessage(t, error)}</Text>}
      </View> : <Auth onDone={returnToPreviousScreen} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  navBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  backText: { fontSize: 14, fontWeight: '600', color: P.green },
  divider: { height: 0.5, backgroundColor: P.line },
  body: { flex: 1, alignItems: 'center', gap: 12, paddingTop: 48, paddingHorizontal: 28 },
  brandMark: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: P.green,
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '800', color: P.ink, marginBottom: 8 },
  signOutBtn: {
    borderRadius: 999, borderWidth: 1, borderColor: P.line,
    paddingVertical: 14, paddingHorizontal: 32, alignItems: 'center',
  },
  error: { color: P.failureText, marginTop: 16 },
  signOutText: { fontSize: 16, fontWeight: '600', color: P.muted },
});
