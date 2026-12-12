import { Ionicons } from '@expo/vector-icons';
import { router, Stack, usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LanguageProvider, useLanguage } from '../i18n/language';
import { P } from '../theme';
import { ChargingGuide } from './ChargingGuide';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <LanguageProvider>
          <AccountHeader />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: P.paper },
              animation: 'slide_from_right',
            }}
          />
        </LanguageProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AccountHeader() {
  const { t } = useLanguage();
  const pathname = usePathname();
  return (
    <SafeAreaView edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.brand}>Plugi</Text>
        <View style={styles.headerActions}>
          <ChargingGuide />
          {pathname !== '/login' && (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('Account')}
              onPress={() => router.push('/login')}
              style={styles.accountLink}
            >
              <Ionicons name="person-outline" size={22} color={P.ink} />
            </Pressable>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  header: {
    alignItems: 'center',
    backgroundColor: P.paper,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 16,
  },
  brand: { color: P.ink, fontSize: 22, fontWeight: '800' },
  headerActions: { flexDirection: 'row', gap: 8 },
  accountLink: {
    alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44, borderRadius: 12, backgroundColor: P.wash,
  },
});
