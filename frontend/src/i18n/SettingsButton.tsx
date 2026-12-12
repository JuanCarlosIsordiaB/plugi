import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { P } from '../theme';
import { languageOptions, useLanguage } from './language';

export default function SettingsButton() {
  const { language, changeLanguage, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={styles.trigger}
      >
        <Text style={styles.triggerText}>{t('Settings')}</Text>
      </Pressable>
      <Modal transparent visible={open} animationType="none" onRequestClose={close}>
        <View style={styles.overlay}>
          <View accessibilityViewIsModal onAccessibilityEscape={close} style={styles.dialog}>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>{t('Settings')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Close settings')} onPress={close} style={styles.iconButton}>
                <Ionicons name="close" size={22} color={P.ink} />
              </Pressable>
            </View>
            <Text style={styles.label}>{t('Language')}</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('Language')} style={styles.options}>
              {languageOptions.map(({ value, name, locale }) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLanguage={locale}
                  accessibilityLabel={name}
                  accessibilityState={{ checked: language === value }}
                  onPress={() => changeLanguage(value)}
                  style={[styles.option, language === value && styles.selected]}
                >
                  <Text style={[styles.optionText, language === value && styles.selectedText]}>{name}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 16 },
  triggerText: { color: P.green, fontSize: 16, fontWeight: '700' },
  iconButton: { borderRadius: 12, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: P.wash },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#0006' },
  dialog: { width: '100%', maxWidth: 360, backgroundColor: P.surface, borderRadius: 18, padding: 20 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: P.ink, fontSize: 22, fontWeight: '800' },
  label: { color: P.ink, fontSize: 16, fontWeight: '700', marginTop: 14, marginBottom: 6 },
  options: { gap: 6 },
  option: { backgroundColor: P.wash, borderRadius: 12, minHeight: 44, padding: 12, justifyContent: 'center' },
  selected: { backgroundColor: P.green },
  optionText: { color: P.ink, fontSize: 16, fontWeight: '700' },
  selectedText: { color: P.surface },
});
