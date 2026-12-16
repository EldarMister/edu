import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, BackHandler, Keyboard, Pressable, StatusBar, StyleSheet,
  type TextInputInstance as NativeTextInput, type ViewInstance as NativeView,
} from 'react-native';
import Reanimated, {
  Extrapolation, interpolate, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// The package root registers all 19 icon fonts (~3.9 MB in the bundle); this file needs one.
import Ionicons from '@expo/vector-icons/Ionicons';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet } from '@/components/BottomSheet';
import { useBottomPanelController } from '@/components/BottomPanel';
import { BrandLogo } from '@/components/BrandLogo';
import { CountryFlag } from '@/components/CountryFlag';
import { PwaIcon } from '@/components/PwaIcon';
import { openPrivacyPolicy } from '@/components/PrivacyPolicyLink';
import { colors } from '@/theme';
import { useThemeMode } from '@/theme/runtime';
import { useLogin } from '@/services/api/auth';
import { useAuth } from '@/store/auth';
import { useTerminalLock, type TerminalRegister } from '@/store/terminalLock';
import { useLocale, type Locale } from '@/store/locale';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import {
  LOGIN_COUNTRIES, formatLoginPhone, loginCountry, loginPhoneValue, parseLoginPhone, type LoginCountry,
} from '@/lib/loginPhone';
import { reconnectSocket } from '@/services/socket';
import { TerminalLockScreen } from './TerminalLockScreen';

// Each language in its own name, as the picker shows it.
const LANGUAGES: { key: Locale; label: string }[] = [
  { key: 'ru', label: 'Русский' },
  { key: 'ky', label: 'Кыргызча' },
];

// The consent line around the link; the words go in a different order in Kyrgyz.
const CONSENT: Record<Locale, { before: string; link: string; after: string }> = {
  ru: { before: 'Нажимая «Войти», вы соглашаетесь с ', link: 'Политикой конфиденциальности', after: '' },
  ky: { before: '«Кирүү» баскычын басуу менен сиз ', link: 'Купуялык саясатына', after: ' макул болосуз' },
};

// Explicit per theme: the card has to match the status bar, the fields have to stand out on the card.
const SURFACES = {
  light: { page: '#EDF0F4', card: '#FFFFFF', field: '#F2F4F7', divider: '#DCE1E8', popover: '#FFFFFF', popoverBorder: '#E2E8F0' },
  dark: { page: '#0B0B0C', card: '#18181A', field: '#26262A', divider: '#3A3A3F', popover: '#232326', popoverBorder: '#3A3A3F' },
} as const;
type Surface = (typeof SURFACES)[keyof typeof SURFACES];
type Anchor = { x: number; y: number; width: number };

const POPOVER_WIDTH = 220;

/**
 * PWA LoginPage: a device signed in as a till, or a register that was locked, asks for a PIN first; the phone and the
 * password stay a tap away.
 */
export function LoginScreen() {
  const deviceToken = useTerminalLock((s) => s.deviceToken);
  const [byPassword, setByPassword] = useState(false);
  const toPassword = useCallback(() => setByPassword(true), []);
  const toPin = useCallback(() => setByPassword(false), []);
  if (deviceToken && !byPassword) return <TerminalLockScreen deviceToken={deviceToken} onPassword={toPassword} />;
  return <PasswordLogin onPin={deviceToken ? toPin : undefined} onDevice={toPin} />;
}

/**
 * Sign-in: the phone with its country (Kyrgyzstan or Russia) and the password on a card at the top, the
 * consent line and the language at the bottom, the button above the keyboard. The button rises and falls with
 * the keyboard frame by frame instead of jumping when the window resizes. «Вход для кассы» swaps the phone for the
 * till's login («Персонал → Кассы»): the device remembers the till and the PIN screen of its cafe opens.
 */
function PasswordLogin({ onPin, onDevice }: {
  /** Back to the PIN screen of the till this device signed in as. */
  onPin?: () => void;
  /** The till's login went through: the PIN screen takes over. */
  onDevice: () => void;
}) {
  const t = useT();
  const [country, setCountry] = useState<LoginCountry>(LOGIN_COUNTRIES[0]);
  const [digits, setDigits] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<'phone' | 'login' | 'password' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [byRegister, setByRegister] = useState(false);
  const [registerLogin, setRegisterLogin] = useState('');
  const [registerPending, setRegisterPending] = useState(false);
  const register = useTerminalLock((s) => s.register);
  const [keyboard, setKeyboard] = useState(false);
  const [root, setRoot] = useState({ width: 0, height: 0 });
  const [languageAnchor, setLanguageAnchor] = useState<Anchor | null>(null);
  const rootRef = useRef<NativeView>(null);
  const languageRef = useRef<NativeView>(null);
  const passwordRef = useRef<NativeTextInput>(null);
  const countries = useBottomPanelController();
  const login = useLogin();
  const setSession = useAuth((s) => s.setSession);
  const locale = useLocale((s) => s.locale);
  const setLocale = useLocale((s) => s.setLocale);
  const mode = useThemeMode();
  const surface = SURFACES[mode];
  // Follows the keyboard's own animation (the window does not resize while this screen is open).
  const keyboardMotion = useAnimatedKeyboard();
  // The app draws under the system navigation bar (edge to edge): on phones with the three buttons the bar
  // would cover «Войти», so the button keeps that inset below it while the keyboard is closed.
  const navigationInset = useSafeAreaInsets().bottom;
  // Reanimated keeps the last height it saw. When the keyboard hides while another window has the focus (the
  // country list) or while this screen is not mounted (after signing in, back here on sign-out), it never sees
  // the end and the bar would stay half way up. `stale` is that leftover: it is taken off the height whenever the
  // keyboard is known to be closed, and dropped as soon as a new keyboard animation reports a smaller height.
  const stale = useSharedValue(0);
  useAnimatedReaction(() => keyboardMotion.height.value, (now) => {
    if (now < stale.value) stale.value = 0;
  });
  const settleClosedKeyboard = useCallback(() => {
    if (Keyboard.isVisible()) return;
    stale.value = withTiming(keyboardMotion.height.value, { duration: 220 });
  }, [keyboardMotion, stale]);
  const barMotion = useAnimatedStyle(() => {
    const height = Math.max(0, keyboardMotion.height.value - stale.value);
    const lifted = interpolate(height, [0, 80], [0, 1], Extrapolation.CLAMP);
    // Over the keyboard the bar loses its rounded top and sinks 8 px into it: a slimmer strip, as before.
    return {
      transform: [{ translateY: -Math.max(0, height - 8 * lifted) }],
      borderTopLeftRadius: 28 * (1 - lifted),
      borderTopRightRadius: 28 * (1 - lifted),
      paddingBottom: 20 + navigationInset * (1 - lifted),
    };
  }, [navigationInset]);
  // Keeps the fields reachable by scrolling on short screens and the footer just above the button.
  const keyboardSpace = useAnimatedStyle(() => ({ height: Math.max(0, keyboardMotion.height.value - stale.value) }));

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboard(false);
      settleClosedKeyboard();
      // Android's back key hides the keyboard but keeps the focus (and the blue frame) on the field.
      TextInput.State.currentlyFocusedInput()?.blur();
    });
    // Opened after sign-out: a height left from the sign-in keyboard must not lift the bar.
    const first = setTimeout(settleClosedKeyboard, 50);
    const later = setTimeout(settleClosedKeyboard, 400);
    return () => {
      shown.remove();
      hidden.remove();
      clearTimeout(first);
      clearTimeout(later);
    };
  }, [settleClosedKeyboard]);

  const onSubmit = () => {
    if (login.isPending) return;
    setError(null);
    if (!digits) {
      setError('Укажите номер телефона');
      return;
    }
    if (password.length < 1) {
      setError('Введите пароль');
      passwordRef.current?.focus();
      return;
    }
    login.mutate(
      { phone: loginPhoneValue(digits, country), password },
      {
        onSuccess: (data) => {
          // Entered with the password: the PIN of a till is for those who take turns at it.
          useTerminalLock.getState().setPinUser(null);
          setSession(data);
          reconnectSocket();
        },
        onError: (e) => setError(apiError(e)),
      },
    );
  };

  const onRegisterSubmit = async () => {
    if (registerPending) return;
    setError(null);
    const value = registerLogin.trim().toLowerCase();
    if (!value) {
      setError('Укажите логин кассы');
      return;
    }
    if (password.length < 1) {
      setError('Введите пароль');
      passwordRef.current?.focus();
      return;
    }
    setRegisterPending(true);
    try {
      const { data } = await api.post<{ deviceToken: string; register: TerminalRegister }>(
        '/auth/terminal/register', { login: value, password });
      const lock = useTerminalLock.getState();
      lock.setRegister(data.register);
      lock.setDevice(data.deviceToken);
      Keyboard.dismiss();
      onDevice();
    } catch (e) {
      setError(apiError(e));
    } finally {
      setRegisterPending(false);
    }
  };
  const pending = login.isPending || registerPending;
  const submit = byRegister ? () => void onRegisterSubmit() : onSubmit;

  const switchMode = useCallback((next: boolean) => {
    setByRegister(next);
    setError(null);
    setPassword('');
    setShowPassword(false);
  }, []);
  // Android's back key returns from the till's login to the phone, and from the password to the PIN screen.
  useEffect(() => {
    if (!byRegister && !onPin) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (byRegister) switchMode(false);
      else onPin?.();
      return true;
    });
    return () => subscription.remove();
  }, [byRegister, onPin, switchMode]);

  const onPhone = (text: string) => {
    const next = parseLoginPhone(text, country);
    if (next.country.id !== country.id) setCountry(next.country);
    setDigits(next.digits);
  };

  const pickCountry = (next: LoginCountry) => {
    setCountry(next);
    setDigits((current) => current.slice(0, next.digits));
    countries.close();
    setTimeout(settleClosedKeyboard, 350);
  };

  const openCountries = () => {
    Keyboard.dismiss();
    countries.open();
    // The list takes the focus while the keyboard is still sliding away: its end is never reported.
    setTimeout(settleClosedKeyboard, 350);
  };

  const openLanguages = () => {
    const measure = () => {
      const button = languageRef.current;
      const frame = rootRef.current;
      if (!button || !frame) return;
      button.measureLayout(frame, (x, y, width) => setLanguageAnchor({ x, y, width }), () => undefined);
    };
    if (keyboard) {
      // The footer slides back down with the keyboard: measure the button where it ends up.
      Keyboard.dismiss();
      setTimeout(measure, 280);
    } else {
      measure();
    }
  };
  const closeLanguages = useCallback(() => setLanguageAnchor(null), []);
  const pickLanguage = useCallback((next: Locale) => {
    setLocale(next);
    setLanguageAnchor(null);
  }, [setLocale]);

  const consent = CONSENT[locale] ?? CONSENT.ru;
  const language = LANGUAGES.find((item) => item.key === locale) ?? LANGUAGES[0];

  return (
    <View
      ref={rootRef}
      collapsable={false}
      style={[styles.root, { backgroundColor: surface.page }]}
      onLayout={(event) => setRoot({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
    >
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={styles.flex}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
          <View style={[styles.card, { backgroundColor: surface.card }]}>
            <View style={styles.column}>
              <View style={styles.logo}><BrandLogo size="login" height={36} /></View>
              <View style={styles.heading}>
                <Text style={styles.title} translate>{byRegister ? 'Вход для кассы' : 'Введите номер телефона и пароль'}</Text>
                {byRegister ? <Text style={styles.lead} translate>Логин и пароль кассы задаёт владелец в «Персонал → Кассы»</Text> : null}
              </View>

              {byRegister ? (
                <View style={[styles.field, { backgroundColor: surface.field, borderColor: focused === 'login' ? colors.primary : surface.field }]}>
                  <TextInput
                    key="register-login"
                    accessibilityLabel="Логин кассы"
                    style={[styles.input, styles.password]}
                    value={registerLogin}
                    onChangeText={setRegisterLogin}
                    placeholder="Логин кассы"
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    autoComplete="off"
                    textContentType="none"
                    importantForAutofill="no"
                    editable={!pending}
                    returnKeyType="next"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    onFocus={() => setFocused('login')}
                    onBlur={() => setFocused((current) => (current === 'login' ? null : current))}
                  />
                </View>
              ) : <View style={[styles.field, { backgroundColor: surface.field, borderColor: focused === 'phone' ? colors.primary : surface.field }]}>
                <FastPressable
                  style={styles.country}
                  onPress={openCountries}
                  accessibilityRole="button"
                  accessibilityLabel="Код страны"
                >
                  <CountryFlag country={country.id} />
                  <Text style={styles.code}>{country.code}</Text>
                  <PwaIcon name="chevronDown" size={18} color={colors.textLight} strokeWidth={2} />
                </FastPressable>
                <View style={[styles.divider, { backgroundColor: surface.divider }]} />
                <TextInput
                  accessibilityLabel="Номер телефона"
                  style={styles.input}
                  value={formatLoginPhone(digits, country)}
                  onChangeText={onPhone}
                  placeholder={country.mask}
                  keyboardType="phone-pad"
                  textContentType="username"
                  autoComplete="username"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  onFocus={() => setFocused('phone')}
                  onBlur={() => setFocused((current) => (current === 'phone' ? null : current))}
                />
              </View>}

              <View style={[styles.field, { backgroundColor: surface.field, borderColor: focused === 'password' ? colors.primary : surface.field }]}>
                <TextInput
                  ref={passwordRef}
                  accessibilityLabel={byRegister ? 'Пароль кассы' : 'Пароль'}
                  style={[styles.input, styles.password]}
                  value={password}
                  onChangeText={setPassword}
                  placeholder={byRegister ? 'Пароль кассы' : 'Пароль'}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType={byRegister ? 'none' : 'password'}
                  autoComplete={byRegister ? 'off' : 'current-password'}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                  onFocus={() => setFocused('password')}
                  onBlur={() => setFocused((current) => (current === 'password' ? null : current))}
                />
                <FastPressable
                  style={styles.eye}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  onPress={() => setShowPassword((value) => !value)}
                >
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textLight} />
                </FastPressable>
              </View>

              {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}

              <View style={styles.alternatives}>
                {byRegister
                  ? <AlternativeButton title="Войти по телефону" surface={surface} disabled={pending} onPress={() => switchMode(false)} />
                  : <>
                    {onPin ? <AlternativeButton title="Войти по ПИН-коду" surface={surface} disabled={pending} onPress={onPin} /> : null}
                    <AlternativeButton title="Вход для кассы" surface={surface} disabled={pending} onPress={() => switchMode(true)} />
                  </>}
                {register ? (
                  <Text style={styles.bound}>
                    {t('Это устройство')} — «{register.name}».{' '}
                    <Text style={styles.boundLink} accessibilityRole="button"
                      onPress={() => useTerminalLock.getState().setRegister(null)} translate>Отвязать</Text>
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          <View style={styles.footer}>
            <Text style={styles.consent}>
              {consent.before}
              <Text style={styles.consentLink} accessibilityRole="link" onPress={openPrivacyPolicy}>{consent.link}</Text>
              {consent.after}
            </Text>
            <FastPressable
              ref={languageRef}
              collapsable={false}
              style={styles.language}
              accessibilityRole="button"
              accessibilityLabel="Язык"
              onPress={openLanguages}
            >
              <PwaIcon name="globe" size={22} color={colors.textPrimary} strokeWidth={1.7} />
              <Text style={styles.languageText}>{language.label}</Text>
              <View style={languageAnchor ? styles.chevronOpen : undefined}>
                <PwaIcon name="chevronDown" size={18} color={colors.textPrimary} strokeWidth={2} />
              </View>
            </FastPressable>
            <Text style={styles.version}>v{Constants.expoConfig?.version ?? '0.1.1'}</Text>
          </View>
          <Reanimated.View style={keyboardSpace} />
        </ScrollView>

        <Reanimated.View style={[styles.bar, { backgroundColor: surface.card }, barMotion]}>
          <FastPressable
            style={[styles.submit, pending && styles.submitBusy]}
            accessibilityRole="button"
            accessibilityLabel="Войти"
            accessibilityState={{ busy: pending }}
            onPress={submit}
          >
            {pending
              ? <ActivityIndicator color="#FFFFFF" />
              : <Text style={styles.submitText} translate>Войти</Text>}
          </FastPressable>
        </Reanimated.View>
      </View>

      {languageAnchor ? (
        <LanguagePopover anchor={languageAnchor} root={root} surface={surface} current={locale}
          onPick={pickLanguage} onClose={closeLanguages} />
      ) : null}

      <BottomSheet {...countries.bind} sheet title="Выберите страну">
        <View style={styles.sheetList}>
          {LOGIN_COUNTRIES.map((item) => {
            const active = item.id === country.id;
            return (
              <FastPressable
                key={item.id}
                style={[styles.option, { backgroundColor: surface.field }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => pickCountry(loginCountry(item.id))}
              >
                <CountryFlag country={item.id} width={27} />
                <Text style={styles.optionText} translate>{item.name}</Text>
                <Text style={styles.optionCode}>{item.code}</Text>
                <View style={styles.optionCheck}>
                  {active ? <PwaIcon name="check" size={20} color={colors.primary} strokeWidth={2.4} /> : null}
                </View>
              </FastPressable>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

/** PWA btn-secondary btn-lg: another way in, under the fields. */
function AlternativeButton({ title, surface, disabled, onPress }: {
  title: string;
  surface: Surface;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <FastPressable
      style={[styles.alternative, { backgroundColor: surface.field }, disabled && styles.alternativeDisabled]}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
    >
      <Text style={styles.alternativeText} translate>{title}</Text>
    </FastPressable>
  );
}

/** The language list over the bottom of the screen, opening up from its button. */
function LanguagePopover({ anchor, root, surface, current, onPick, onClose }: {
  anchor: Anchor;
  root: { width: number; height: number };
  surface: Surface;
  current: Locale;
  onPick: (locale: Locale) => void;
  onClose: () => void;
}) {
  const shown = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [shown]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  const left = Math.min(
    Math.max(12, anchor.x + anchor.width / 2 - POPOVER_WIDTH / 2),
    Math.max(12, root.width - POPOVER_WIDTH - 12),
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрыть" />
      <Animated.View
        style={[
          styles.popover,
          {
            left,
            bottom: root.height - anchor.y + 6,
            backgroundColor: surface.popover,
            borderColor: surface.popoverBorder,
            opacity: shown,
            transform: [
              { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
              { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
            ],
          },
        ]}
      >
        {LANGUAGES.map((item) => {
          const active = item.key === current;
          return (
            <FastPressable
              key={item.key}
              style={styles.popoverItem}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onPick(item.key)}
            >
              <Text style={[styles.popoverText, active && styles.popoverTextActive]}>{item.label}</Text>
              {active ? <PwaIcon name="check" size={20} color={colors.textPrimary} strokeWidth={2.2} /> : null}
            </FastPressable>
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  card: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingTop: 44,
    paddingBottom: 20,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  column: { width: '100%', maxWidth: 440, gap: 14 },
  logo: { alignItems: 'center', marginBottom: 10 },
  heading: { gap: 6, marginBottom: 14 },
  title: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.textPrimary,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  lead: { fontSize: 15, lineHeight: 21, color: colors.textMuted, textAlign: 'center', paddingHorizontal: 8 },
  field: { height: 62, borderRadius: 16, borderWidth: 2, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  country: { height: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 12 },
  code: { fontSize: 17, fontWeight: '500', color: colors.textPrimary },
  divider: { width: 2, alignSelf: 'stretch' },
  input: { flex: 1, height: '100%', paddingHorizontal: 14, fontSize: 17, color: colors.textPrimary },
  password: { paddingLeft: 18 },
  eye: { height: '100%', justifyContent: 'center', paddingHorizontal: 16 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 19, paddingHorizontal: 4 },
  alternatives: { gap: 10, marginTop: 2 },
  alternative: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  alternativeDisabled: { opacity: 0.6 },
  alternativeText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  bound: { fontSize: 13, lineHeight: 19, color: colors.textMuted, textAlign: 'center', paddingHorizontal: 8 },
  boundLink: { color: colors.primary, fontWeight: '500' },
  footer: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 28,
    paddingBottom: 14,
    gap: 14,
  },
  consent: { fontSize: 13, lineHeight: 19, color: colors.textMuted, textAlign: 'center', maxWidth: 360 },
  consentLink: { color: colors.textPrimary, textDecorationLine: 'underline' },
  language: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 },
  languageText: { fontSize: 16, fontWeight: '500', color: colors.textPrimary },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  version: { fontSize: 11, color: colors.textLight },
  bar: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20, alignItems: 'center' },
  submit: {
    width: '100%',
    maxWidth: 440,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  submitBusy: { opacity: 0.85 },
  submitText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  popover: {
    position: 'absolute',
    width: POPOVER_WIDTH,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  popoverItem: { height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  popoverText: { fontSize: 16, color: colors.textSecondary },
  popoverTextActive: { color: colors.textPrimary, fontWeight: '600' },
  sheetList: { gap: 10, paddingBottom: 8 },
  option: { height: 60, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  optionText: { flex: 1, fontSize: 16, fontWeight: '500', color: colors.textPrimary },
  optionCode: { fontSize: 16, color: colors.textMuted },
  optionCheck: { width: 22, alignItems: 'flex-end' },
});
