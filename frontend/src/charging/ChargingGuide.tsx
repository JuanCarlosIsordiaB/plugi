import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../i18n/language';
import { P } from '../theme';
import { guideSteps } from './guideSteps';

export function ChargingGuide() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);
  const title = useRef<ComponentRef<typeof Text>>(null);
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const current = guideSteps[step];
  const last = step === guideSteps.length - 1;

  useEffect(() => {
    if (!open) return;
    let useInitialValue = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      useInitialValue = false;
      setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (useInitialValue) setReduceMotion(value);
    }).catch(() => {});
    return () => {
      useInitialValue = false;
      subscription.remove();
    };
  }, [open]);

  function openGuide() {
    setStep(0);
    setReduceMotion(true);
    setOpen(true);
  }

  function closeGuide() {
    setOpen(false);
  }

  function progress(index: number) {
    return t('Step {step} of {total}', { step: index + 1, total: guideSteps.length });
  }

  function goToStep(index: number) {
    setStep(index);
    AccessibilityInfo.announceForAccessibility(`${progress(index)}. ${t(guideSteps[index].title)}`);
  }

  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={t('Charging guide')}
        onPress={openGuide}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      >
        <Ionicons name="help-circle-outline" size={24} color={P.ink} />
      </Pressable>
      <Modal
        visible={open}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={closeGuide}
        onShow={() => {
          if (title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
        }}
        onDismiss={() => {
          if (trigger.current) AccessibilityInfo.sendAccessibilityEvent(trigger.current, 'focus');
        }}
      >
        {open && (
          <View style={[
            styles.overlay,
            {
              paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12,
              paddingLeft: insets.left + 12, paddingRight: insets.right + 12,
            },
          ]}>
            <View style={styles.panel} accessibilityViewIsModal onAccessibilityEscape={closeGuide}>
              <View style={styles.header}>
                <Text ref={title} accessible accessibilityRole="header" style={styles.headerTitle}>{t('Charging guide')}</Text>
                <Pressable
                  accessibilityLabel={t('Close')}
                  accessibilityRole="button"
                  onPress={closeGuide}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Ionicons name="close" size={22} color={P.ink} />
                </Pressable>
              </View>
              <ScrollView key={step} style={styles.scroll} contentContainerStyle={styles.body}>
                <Image
                  key={reduceMotion ? 'still' : 'animation'}
                  accessible={false}
                  source={reduceMotion ? current.still : current.animation}
                  contentFit="contain"
                  useAppleWebpCodec={false}
                  style={styles.illustration}
                />
                <View style={styles.progress}>
                  <Text style={styles.progressLabel}>{progress(step)}</Text>
                  <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {guideSteps.map(({ title }, index) => (
                      <View key={title} style={[styles.segment, index <= step && styles.segmentFilled]} />
                    ))}
                  </View>
                </View>
                <Text accessibilityRole="header" style={styles.title}>{t(current.title)}</Text>
                <Text style={styles.description}>{t(current.description)}</Text>
                {current.tip && <Text style={styles.tip}>{t(current.tip)}</Text>}
              </ScrollView>
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: step === 0 }}
                  disabled={step === 0}
                  onPress={() => goToStep(step - 1)}
                  style={({ pressed }) => [styles.action, styles.back, step === 0 && styles.disabled, pressed && styles.pressed]}
                >
                  <Text style={styles.actionText}>{t('Previous')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => last ? closeGuide() : goToStep(step + 1)}
                  style={({ pressed }) => [styles.action, styles.next, pressed && styles.pressed]}
                >
                  <Text style={styles.actionText}>{t(last ? 'Done' : 'Next')}</Text>
                  <Ionicons name={last ? 'checkmark' : 'arrow-forward'} size={18} color={P.ink} />
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44,
    borderRadius: 12, backgroundColor: P.wash,
  },
  pressed: { opacity: 0.68 },
  overlay: {
    flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#17271E99',
  },
  panel: {
    width: '100%', maxWidth: 480, maxHeight: '100%', borderRadius: 26,
    backgroundColor: P.surface, overflow: 'hidden',
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 10, gap: 12,
  },
  headerTitle: { flex: 1, color: P.green, fontSize: 17, fontWeight: '800' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  illustration: {
    width: '100%', aspectRatio: 1.5, borderRadius: 16, overflow: 'hidden',
  },
  progress: { marginTop: 6, gap: 8 },
  progressLabel: { color: P.green, fontSize: 13, fontWeight: '800' },
  segments: { flexDirection: 'row', gap: 5 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: P.line },
  segmentFilled: { backgroundColor: P.green },
  title: { color: P.ink, fontSize: 24, fontWeight: '800' },
  description: { color: P.muted, fontSize: 16, lineHeight: 23 },
  tip: { color: P.green, fontSize: 14, lineHeight: 20 },
  actions: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8,
    padding: 16, borderTopColor: P.line, borderTopWidth: StyleSheet.hairlineWidth,
  },
  action: {
    minHeight: 48, minWidth: 104, paddingHorizontal: 14, paddingVertical: 8,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderRadius: 12,
  },
  back: { backgroundColor: P.wash },
  next: { backgroundColor: P.lime },
  disabled: { opacity: 0.5 },
  actionText: { color: P.ink, fontWeight: '800', fontSize: 16 },
});
