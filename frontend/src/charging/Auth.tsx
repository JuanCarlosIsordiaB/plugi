import { errorMessage, useLanguage } from '../i18n/language';
import SettingsButton from '../i18n/SettingsButton';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import mascot from '../../assets/mascot/mascot.png';
import { signIn, signUp, startSession, verifyCode } from './api';
import { loadFavorites } from './favorites';
import { P } from '../theme';

type Step = 'signIn' | 'signUp' | 'verify2fa';

const mascotEntrance = FadeInDown
  .withInitialValues({ opacity: 0.7, transform: [{ translateY: 8 }] })
  .duration(360)
  .reduceMotion(ReduceMotion.System);

interface Props { onDone?: () => void }

function InputField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.inputField}>
      <Text style={styles.inputLabel}>{label}</Text>
      {children}
    </View>
  );
}

function PrimaryButton({ label, onPress, loading, disabled }: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <TouchableOpacity
      style={[styles.primaryBtn, (disabled || loading) && styles.primaryBtnDisabled]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.76}
    >
      {loading
        ? <ActivityIndicator color={P.muted} />
        : <Text style={[styles.primaryBtnText, (disabled || loading) && { color: P.muted }]}>{label}</Text>}
    </TouchableOpacity>
  );
}

export default function Auth({ onDone }: Props) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const codeRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const stepMeta = {
    signIn: { title: t("Sign in"), subtitle: t("Manage your vehicles, messages, and station activity."), button: t("Sign in") },
    signUp: { title: t("Create account"), subtitle: t("Connect with EV stations and the driving community."), button: t("Create account") },
    verify2fa: { title: t("Verify your sign-in"), subtitle: t("Enter the 6-digit code from your authenticator app."), button: t("Verify code") },
  }[step];

  const canSubmit = step === 'verify2fa'
    ? code.length === 6
    : email.trim().length > 0 && password.length >= 8;

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      if (step === 'verify2fa') {
        const tokens = await verifyCode(code, challengeId, new AbortController().signal);
        startSession(tokens);
        await loadFavorites();
        onDone?.();
        return;
      }
      if (step === 'signIn') {
        const result = await signIn(email.trim(), password, new AbortController().signal);
        if ('requiresTwoFactor' in result && result.requiresTwoFactor) {
          setChallengeId(result.challengeId);
          setStep('verify2fa');
          return;
        }
        if ('accessToken' in result) {
          startSession(result);
          await loadFavorites();
          onDone?.();
          return;
        }
      }
      if (step === 'signUp') {
        const result = await signUp(name.trim(), email.trim(), password, new AbortController().signal);
        if ('accessToken' in result) {
          startSession(result);
          await loadFavorites();
          onDone?.();
        }
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 44 }]}
        keyboardShouldPersistTaps="handled"
      >
        {step === 'verify2fa' ? (
          <View style={styles.securityMark} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Ionicons name="shield-checkmark" size={28} color={P.surface} />
          </View>
        ) : (
          <Animated.View entering={mascotEntrance} style={styles.mascotMark}>
            <Image source={mascot} style={styles.mascot} resizeMode="contain" />
          </Animated.View>
        )}
        <Text style={styles.title}>{stepMeta.title}</Text>
        <Text style={styles.subtitle}>{stepMeta.subtitle}</Text>

        {/* Error */}
        {error != null && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={15} color={P.failureText} />
            <Text style={styles.errorText}>{errorMessage(t, error)}</Text>
          </View>
        )}

        {/* Fields */}
        <View style={styles.fields}>
          {step === 'verify2fa' ? (
            <InputField label={t("Verification code")}>
              <TextInput
                ref={codeRef}
                style={styles.inputText}
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="000000"
                placeholderTextColor={P.muted}
                autoFocus
              />
            </InputField>
          ) : (
            <>
              {step === 'signUp' && (
                <InputField label={t("Name")}>
                  <TextInput
                    style={styles.inputText}
                    value={name}
                    onChangeText={setName}
                    placeholder={t("Your name")}
                    placeholderTextColor={P.muted}
                    textContentType="name"
                    autoCapitalize="words"
                    returnKeyType="next"
                    onSubmitEditing={() => emailRef.current?.focus()}
                  />
                </InputField>
              )}
              <InputField label={t("Email")}>
                <TextInput
                  ref={emailRef}
                  style={styles.inputText}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={P.muted}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />
              </InputField>
              <InputField label={t("Password")}>
                <View style={styles.passwordRow}>
                  <TextInput
                    ref={passwordRef}
                    style={[styles.inputText, { flex: 1 }]}
                    value={password}
                    onChangeText={setPassword}
                    placeholder={step === 'signUp' ? t("8+ characters") : '••••••••'}
                    placeholderTextColor={P.muted}
                    secureTextEntry={!showPassword}
                    textContentType={step === 'signUp' ? 'newPassword' : 'password'}
                    returnKeyType="done"
                    onSubmitEditing={canSubmit ? submit : undefined}
                  />
                  <Pressable accessibilityRole="button" accessibilityLabel={t(showPassword ? 'Hide password' : 'Show password')} onPress={() => setShowPassword(v => !v)} style={styles.eyeBtn}>
                    <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={P.muted} />
                  </Pressable>
                </View>
              </InputField>
            </>
          )}
        </View>

        {/* Submit */}
        <PrimaryButton
          label={stepMeta.button}
          onPress={submit}
          loading={loading}
          disabled={!canSubmit}
        />

        {/* Toggle sign in / sign up */}
        {step !== 'verify2fa' && (
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>
              {step === 'signIn' ? t("Don't have an account?") + " " : t("Already have an account?") + " "}
            </Text>
            <TouchableOpacity onPress={() => { setError(null); setStep(step === 'signIn' ? 'signUp' : 'signIn'); }}>
              <Text style={styles.toggleLink}>{step === 'signIn' ? t("Sign up") : t("Sign in")}</Text>
            </TouchableOpacity>
          </View>
        )}
        <SettingsButton />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.paper },
  scroll: { paddingHorizontal: 28, paddingTop: 36, alignItems: 'stretch', maxWidth: 460, alignSelf: 'center', width: '100%' },

  mascotMark: { alignSelf: 'center', marginBottom: 18 },
  mascot: { width: 78, height: 78 },
  securityMark: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: P.green,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 18,
  },
  title: { fontSize: 22, fontWeight: '800', color: P.ink, textAlign: 'center', marginBottom: 6 },
  subtitle: { fontSize: 14, color: P.muted, textAlign: 'center', marginBottom: 28 },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: P.failure,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  errorText: { flex: 1, fontSize: 14, color: P.failureText },

  fields: { gap: 10, marginBottom: 20 },
  inputField: {
    backgroundColor: P.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.line,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  inputLabel: { fontSize: 11, color: P.muted, marginBottom: 4 },
  inputText: { fontSize: 16, color: P.ink, minHeight: 24, padding: 0 },
  passwordRow: { flexDirection: 'row', alignItems: 'center' },
  eyeBtn: { padding: 4 },

  primaryBtn: {
    backgroundColor: P.green,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    minHeight: 54,
    justifyContent: 'center',
    marginBottom: 20,
  },
  primaryBtnDisabled: { backgroundColor: P.wash },
  primaryBtnText: { fontSize: 16, fontWeight: '700', color: P.surface },

  toggleRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  toggleLabel: { fontSize: 14, color: P.muted },
  toggleLink: { fontSize: 14, fontWeight: '700', color: P.green },
});
