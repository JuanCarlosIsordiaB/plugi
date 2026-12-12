import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { P } from '../theme';
import { useLanguage } from './language';

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <View style={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>{t('Page not found')}</Text>
      <Link href="/" style={styles.link}>{t('Back to map')}</Link>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  title: { color: P.ink, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  link: { color: P.green, minHeight: 44, padding: 12, fontWeight: '700' },
});
