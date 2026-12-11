import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, endSession, signOut, useSignedIn } from './api';
import Auth from './Auth';
import { clearFavorites } from './favorites';
import { type BlockedUser, deleteAccount, listBlockedUsers, unblockUser } from './photos';
import { P } from '../theme';

type Sheet = null | 'blocked' | 'delete';

export default function Account() {
  const insets = useSafeAreaInsets();
  const isSignedIn = useSignedIn();
  const [signingOut, setSigningOut] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);

  if (!isSignedIn) return <Auth onDone={() => router.back()} />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button">
          <Ionicons name="chevron-back" size={16} color={P.green} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.divider} />

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 32 }]}>
        <View style={styles.brandMark}>
          <Ionicons name="person" size={28} color={P.surface} />
        </View>
        <Text style={styles.title} accessibilityRole="header">Your account</Text>

        <View style={styles.group}>
          <Row icon="person-remove-outline" label="Blocked users" onPress={() => setSheet('blocked')} />
          {/* PLACEHOLDER: no support or privacy policy URL is configured yet. Replace before any store release. */}
          <Row icon="help-circle-outline" label="Support" placeholder
            onPress={() => Alert.alert('Support', 'Placeholder: the support page is not available yet.')} />
          <Row icon="document-text-outline" label="Privacy policy" placeholder
            onPress={() => Alert.alert('Privacy policy', 'Placeholder: the privacy policy page is not available yet.')} />
        </View>

        <TouchableOpacity
          style={styles.signOutBtn}
          onPress={async () => {
            setSigningOut(true);
            try { await signOut(); } finally { setSigningOut(false); }
          }}
          disabled={signingOut}
          accessibilityRole="button"
        >
          <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Sign out'}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.deleteLink} onPress={() => setSheet('delete')} accessibilityRole="button">
          <Text style={styles.deleteLinkText}>Delete account</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal visible={sheet !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(null)}>
        {sheet === 'blocked' && <BlockedUsers onClose={() => setSheet(null)} />}
        {sheet === 'delete' && <DeleteAccount onClose={() => setSheet(null)} />}
      </Modal>
    </View>
  );
}

function Row({ icon, label, onPress, placeholder = false }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; placeholder?: boolean;
}) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} accessibilityRole="button"
      accessibilityLabel={placeholder ? label + ', placeholder, not available yet' : label}>
      <Ionicons name={icon} size={20} color={P.green} />
      <Text style={styles.rowText}>{label}</Text>
      {placeholder && <Text style={styles.placeholderBadge}>Placeholder</Text>}
      <Ionicons name="chevron-forward" size={16} color={P.muted} />
    </TouchableOpacity>
  );
}

function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.sheetHeader}>
      <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
      <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
        <Ionicons name="close" size={20} color={P.ink} />
      </TouchableOpacity>
    </View>
  );
}

function BlockedUsers({ onClose }: { onClose: () => void }) {
  const [blocked, setBlocked] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listBlockedUsers(controller.signal)
      .then(list => { setBlocked(list); setError(null); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Blocked users could not load.'); });
    return () => controller.abort();
  }, [attempt]);

  async function unblock(item: BlockedUser) {
    setRemoving(item.id);
    setError(null);
    try {
      await unblockUser(item.id);
      setBlocked(list => list?.filter(entry => entry.id !== item.id) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not unblock. Try again.');
    } finally {
      setRemoving(null);
    }
  }

  return (
    <View style={styles.sheet}>
      <SheetHeader title="Blocked users" onClose={onClose} />
      <Text style={styles.sheetLead}>You do not see photos from people you block. Unblock them to see their photos again.</Text>
      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>
          {!blocked && (
            <TouchableOpacity onPress={() => { setError(null); setAttempt(value => value + 1); }} accessibilityRole="button">
              <Text style={styles.linkText}>Try again</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {!blocked ? (!error && <ActivityIndicator color={P.green} style={{ marginTop: 24 }} />) : blocked.length === 0 ? (
        <Text style={styles.empty}>You have not blocked anyone.</Text>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 8 }}>
          {blocked.map(item => (
            <View key={item.id} style={styles.blockedRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowText}>{item.label}</Text>
                <Text style={styles.blockedDate}>Blocked {new Date(item.blockedAt).toLocaleDateString()}</Text>
              </View>
              <TouchableOpacity style={styles.unblock} onPress={() => unblock(item)} disabled={removing !== null} accessibilityRole="button"
                accessibilityLabel={'Unblock ' + item.label}>
                {removing === item.id ? <ActivityIndicator color={P.green} /> : <Text style={styles.linkText}>Unblock</Text>}
              </TouchableOpacity>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    Alert.alert('Delete your account?', 'This permanently deletes your account, photos, vehicles, conversations, and favorites. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => { void run(); } },
    ]);
  }

  async function run() {
    setPending(true);
    setError(null);
    try {
      await deleteAccount(password);
      // The server revokes every session; drop the local one without another request.
      clearFavorites();
      endSession();
      onClose();
      router.replace('/');
      Alert.alert('Account deleted', 'Your account and its data were deleted.');
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 400 || cause.status === 403)) {
        setError(password ? 'The password is incorrect.' : 'Enter your password, or sign out and sign in again, then retry within 10 minutes.');
      } else if (cause instanceof ApiError && cause.status === 409) {
        setError('Your account is already being deleted.');
      } else {
        setError(cause instanceof Error ? cause.message : 'The account could not be deleted. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <KeyboardAvoidingView style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title="Delete account" onClose={onClose} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
        <Text style={styles.sheetLead}>
          Deleting your account removes your profile, charger photos, vehicles, conversations, favorites, and blocks, and signs you out
          everywhere. Status reports you sent stay as anonymous history.
        </Text>
        <Text style={styles.inputLabel}>Password</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={value => { setPassword(value); setError(null); }}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          editable={!pending}
          accessibilityLabel="Password"
        />
        <Text style={styles.hint}>If you signed in without a password, leave this empty. You must have signed in within the last 10 minutes.</Text>
        {error && <Text style={[styles.errorBox, styles.errorText]} accessibilityRole="alert">{error}</Text>}
        <TouchableOpacity style={styles.danger} onPress={confirm} disabled={pending} accessibilityRole="button">
          {pending ? <ActivityIndicator color="#fff" /> : <Text style={styles.dangerText}>Delete account</Text>}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  navBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  backText: { fontSize: 14, fontWeight: '600', color: P.green },
  divider: { height: 0.5, backgroundColor: P.line },
  body: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 28 },
  brandMark: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: P.green,
    alignItems: 'center', justifyContent: 'center', marginBottom: 18,
  },
  title: { fontSize: 22, fontWeight: '800', color: P.ink, marginBottom: 28 },
  group: { alignSelf: 'stretch', backgroundColor: P.surface, borderRadius: 14, borderWidth: 1, borderColor: P.line, marginBottom: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14 },
  rowText: { flex: 1, fontSize: 16, fontWeight: '600', color: P.ink },
  placeholderBadge: {
    fontSize: 11, fontWeight: '700', color: P.occupiedText, backgroundColor: P.occupied,
    borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden',
  },
  signOutBtn: {
    borderRadius: 999, borderWidth: 1, borderColor: P.line,
    paddingVertical: 14, paddingHorizontal: 32, alignItems: 'center',
  },
  signOutText: { fontSize: 16, fontWeight: '600', color: P.muted },
  deleteLink: { marginTop: 18, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  deleteLinkText: { fontSize: 15, fontWeight: '700', color: P.failureText },

  sheet: { flex: 1, backgroundColor: P.paper, paddingHorizontal: 20 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 18, paddingBottom: 8 },
  sheetTitle: { fontSize: 22, fontWeight: '800', color: P.ink },
  sheetLead: { fontSize: 15, color: P.muted, lineHeight: 21, marginBottom: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: 15, color: P.muted, marginTop: 24, textAlign: 'center' },
  blockedRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: P.surface, borderRadius: 12,
    borderWidth: 1, borderColor: P.line, paddingHorizontal: 14, paddingVertical: 10,
  },
  blockedDate: { fontSize: 12, color: P.muted, marginTop: 2 },
  unblock: { minHeight: 44, minWidth: 80, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '700', color: P.green },
  errorBox: { backgroundColor: P.failure, borderRadius: 12, padding: 12, marginBottom: 12, gap: 6, overflow: 'hidden' },
  errorText: { color: P.failureText },
  inputLabel: { fontSize: 13, fontWeight: '700', color: P.muted },
  input: {
    borderWidth: 1, borderColor: P.line, borderRadius: 12, backgroundColor: P.surface,
    paddingHorizontal: 14, minHeight: 48, fontSize: 16, color: P.ink,
  },
  hint: { fontSize: 13, color: P.muted },
  danger: { backgroundColor: P.failureText, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  dangerText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
