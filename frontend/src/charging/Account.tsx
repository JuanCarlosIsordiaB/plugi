import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signOut, useSignedIn } from './api';
import Auth from './Auth';
import { P } from '../theme';

export default function Account() {
  const insets = useSafeAreaInsets();
  const isSignedIn = useSignedIn();
  const [signingOut, setSigningOut] = useState(false);

  if (!isSignedIn) return <Auth onDone={() => router.back()} />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={16} color={P.green} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.divider} />

      <View style={styles.body}>
        <View style={styles.brandMark}>
          <Ionicons name="person" size={28} color={P.surface} />
        </View>
        <Text style={styles.title}>Your account</Text>

        <TouchableOpacity
          style={styles.signOutBtn}
          onPress={async () => {
            setSigningOut(true);
            try { await signOut(); } finally { setSigningOut(false); }
          }}
          disabled={signingOut}
        >
          <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Sign out'}</Text>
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
  divider: { height: 0.5, backgroundColor: P.line },
  body: { flex: 1, alignItems: 'center', paddingTop: 48, paddingHorizontal: 28 },
  brandMark: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: P.green,
    alignItems: 'center', justifyContent: 'center', marginBottom: 18,
  },
  title: { fontSize: 22, fontWeight: '800', color: P.ink, marginBottom: 32 },
  signOutBtn: {
    borderRadius: 999, borderWidth: 1, borderColor: P.line,
    paddingVertical: 14, paddingHorizontal: 32, alignItems: 'center',
  },
  signOutText: { fontSize: 16, fontWeight: '600', color: P.muted },
});
