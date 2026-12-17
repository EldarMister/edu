import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, StatusBar, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { reconnectSocket } from '@/services/socket';
import { useAuth } from '@/store/auth';
import { useTerminalLock, type PinStaff } from '@/store/terminalLock';
import { ThemeScope } from '@/theme';
import type { LoginResponse } from '@/types';

const PIN_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
// PWA terminal-lock.css: the screen stands in for the register, which is black whatever theme the app is in.
const LOCK = {
  bg: '#000000', ink: '#FFFFFF', tile: '#333333', pressed: '#2664D8', muted: '#B4B4B4', ring: '#6F6F6F',
  link: '#6F9BF0', error: '#FF5A4D',
} as const;
const TILE_MIN = 180;
const TILE_MAX = 220;
const GAP = 10;

/**
 * PWA TerminalLockScreen: the screen of a locked register. An employee picks their own tile and enters their PIN, and
 * the register opens under their account. The phone and the password stay one tap away.
 */
export function TerminalLockScreen({ deviceToken, onPassword }: { deviceToken: string; onPassword: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [selected, setSelected] = useState<PinStaff | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const register = useTerminalLock((s) => s.register);
  const short = height <= 560;

  const staff = useQuery({
    // As fresh as in the PWA: a PIN set a moment ago shows up when the screen opens again.
    queryKey: ['terminal-lock-staff', deviceToken], retry: false, staleTime: 10_000,
    queryFn: async () => (await api.post<PinStaff[]>('/auth/terminal/staff', { deviceToken })).data,
  });
  // The device token ran out or the cafe took every PIN away: only the password is left.
  const expired = isAxiosError(staff.error) && staff.error.response?.status === 401;
  useEffect(() => {
    if (!expired) return;
    useTerminalLock.getState().clearDevice();
    onPassword();
  }, [expired, onPassword]);

  const enter = useCallback(async (employee: PinStaff, code: string) => {
    setChecking(true);
    setError('');
    try {
      const { data } = await api.post<LoginResponse & { deviceToken: string }>(
        '/auth/terminal/pin', { deviceToken, userId: employee.id, pin: code });
      const lock = useTerminalLock.getState();
      lock.setDevice(data.deviceToken);
      lock.setPinUser(data.user.id);
      useAuth.getState().setSession(data);
      reconnectSocket();
    } catch (err) {
      setError(apiError(err));
      setPin('');
      setChecking(false);
    }
  }, [deviceToken]);

  const press = useCallback((digit: string) => {
    if (!selected || checking || pin.length >= PIN_LENGTH) return;
    const next = pin + digit;
    setError('');
    setPin(next);
    if (next.length === PIN_LENGTH) void enter(selected, next);
  }, [selected, checking, pin, enter]);
  const erase = useCallback(() => { if (!checking) setPin((value) => value.slice(0, -1)); }, [checking]);
  const back = useCallback(() => { setSelected(null); setPin(''); setError(''); }, []);

  // Android's back key leaves the PIN pad for the list, as «Назад» does.
  useEffect(() => {
    if (!selected) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!checking) back();
      return true;
    });
    return () => subscription.remove();
  }, [selected, checking, back]);

  // CSS grid «repeat(auto-fit, minmax(180px, 220px))» centred in min(100%, 940px).
  const row = Math.min(width - 32, 940);
  const columns = Math.max(1, Math.floor((row + GAP) / (TILE_MIN + GAP)));
  const tile = Math.min(TILE_MAX, (row - GAP * (columns - 1)) / columns);

  return (
    <ThemeScope mode="light">
      <StatusBar barStyle="light-content" />
      <ScrollView style={styles.root} bounces={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, short && styles.contentShort,
          { paddingTop: Math.max(24, insets.top), paddingBottom: Math.max(20, insets.bottom) }]}>
        <View style={styles.head}>
          <PwaIcon name="lock" size={28} color={LOCK.ink} strokeWidth={2} />
          {register ? <View style={styles.register}><Text style={styles.registerText}>{register.name}</Text></View> : null}
          <Text style={styles.title} accessibilityRole="header" translate>Касса заблокирована</Text>
          <Text style={styles.subtitle} translate>{selected ? 'Введите ПИН-код' : 'Выберите себя'}</Text>
        </View>

        {selected ? (
          <View style={styles.pin}>
            <Text style={styles.name}>{selected.name}</Text>
            <View style={styles.dots} accessibilityRole="text" accessibilityLabel={`${t('Введено цифр')}: ${pin.length}`}>
              {Array.from({ length: PIN_LENGTH }, (_, index) => (
                <View key={index} style={[styles.dot, index < pin.length && styles.dotOn]} />
              ))}
            </View>
            <View style={styles.error}>
              {checking ? <ActivityIndicator color={LOCK.ink} /> : error
                ? <Text accessibilityRole="alert" style={styles.errorText} translate>{error}</Text> : null}
            </View>
            <View style={styles.pad}>
              {KEYS.map((digit) => <PadKey key={digit} label={digit} short={short} disabled={checking} onPress={() => press(digit)} />)}
              <PadKey label="Назад" text short={short} disabled={checking} onPress={back} />
              <PadKey label="0" short={short} disabled={checking} onPress={() => press('0')} />
              <PadKey label="⌫" accessibilityLabel="Стереть" short={short} disabled={checking || !pin} onPress={erase} />
            </View>
          </View>
        ) : staff.isLoading ? (
          <View style={styles.note}><ActivityIndicator color={LOCK.ink} /></View>
        ) : staff.isError && !expired ? (
          <View style={styles.note}>
            <Text accessibilityRole="alert" style={styles.noteText} translate>{apiError(staff.error)}</Text>
            <FastPressable accessibilityRole="button" style={styles.link} onPress={() => void staff.refetch()}>
              <Text style={styles.linkText} translate>Повторить</Text>
            </FastPressable>
          </View>
        ) : staff.data?.length ? (
          <View style={[styles.staff, { width: row }]}>
            {staff.data.map((employee) => (
              <FastPressable key={employee.id} accessibilityRole="button" accessibilityLabel={employee.name}
                onPress={() => { setSelected(employee); setPin(''); setError(''); }}
                style={({ pressed }) => [styles.tile, { width: tile }, pressed && styles.tilePressed]}>
                <Text style={styles.tileName} numberOfLines={1}>{employee.name}</Text>
                {employee.positionName ? <Text style={styles.tilePosition} numberOfLines={1} translate>{employee.positionName}</Text> : null}
              </FastPressable>
            ))}
          </View>
        ) : (
          <View style={styles.note}>
            <Text style={styles.noteText} translate>Ни у кого из сотрудников кассы нет ПИН-кода. Задайте его в карточке сотрудника</Text>
          </View>
        )}

        <FastPressable accessibilityRole="button" style={[styles.link, styles.passwordLink]} onPress={onPassword}>
          <Text style={styles.linkText} translate>Войти по телефону и паролю</Text>
        </FastPressable>
      </ScrollView>
    </ThemeScope>
  );
}

function PadKey({ label, text = false, short, disabled, accessibilityLabel, onPress }: {
  label: string;
  text?: boolean;
  short: boolean;
  disabled: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.key, short && styles.keyShort, pressed && styles.keyPressed, disabled && styles.keyDisabled]}>
      {({ pressed }) => <Text style={[styles.keyText, text && styles.keyTextSmall, pressed && styles.keyTextPressed]}
        translate={text}>{label}</Text>}
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LOCK.bg },
  content: { flexGrow: 1, alignItems: 'center', gap: 20, paddingHorizontal: 16, backgroundColor: LOCK.bg },
  contentShort: { gap: 12 },
  head: { marginTop: 'auto', alignItems: 'center', gap: 6 },
  register: {
    paddingVertical: 2, paddingHorizontal: 12, borderWidth: 1, borderColor: LOCK.ink, borderRadius: 999, opacity: 0.8,
  },
  registerText: { color: LOCK.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  title: { color: LOCK.ink, fontSize: 24, lineHeight: 32, fontWeight: '600', textAlign: 'center' },
  subtitle: { color: LOCK.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  staff: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: GAP },
  tile: {
    minHeight: 88, justifyContent: 'center', alignItems: 'flex-start', gap: 4, paddingVertical: 12, paddingHorizontal: 16,
    borderRadius: 6, backgroundColor: LOCK.tile,
  },
  tilePressed: { backgroundColor: '#3D3D3D' },
  tileName: { maxWidth: '100%', color: LOCK.ink, fontSize: 18, lineHeight: 26, fontWeight: '500' },
  tilePosition: { maxWidth: '100%', color: LOCK.muted, fontSize: 14, lineHeight: 20 },
  pin: { alignItems: 'center', gap: 14 },
  name: { color: LOCK.ink, fontSize: 20, lineHeight: 28, fontWeight: '500', textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 14 },
  dot: { width: 16, height: 16, borderRadius: 999, borderWidth: 2, borderColor: LOCK.ring },
  dotOn: { borderColor: LOCK.pressed, backgroundColor: LOCK.pressed },
  error: { minHeight: 22, justifyContent: 'center', alignItems: 'center' },
  errorText: { color: LOCK.error, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  pad: { width: 88 * 3 + GAP * 2, flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  key: { width: 88, height: 68, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: LOCK.tile },
  keyShort: { height: 54 },
  keyPressed: { backgroundColor: LOCK.pressed },
  keyDisabled: { opacity: 0.45 },
  keyText: { color: LOCK.ink, fontSize: 26, lineHeight: 32, fontWeight: '500' },
  keyTextSmall: { fontSize: 15, lineHeight: 20 },
  keyTextPressed: { color: '#FFFFFF' },
  note: { alignItems: 'center', gap: 12, maxWidth: 420 },
  noteText: { color: LOCK.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  link: { paddingVertical: 10, paddingHorizontal: 14 },
  passwordLink: { marginBottom: 'auto' },
  linkText: { color: LOCK.link, fontSize: 15, lineHeight: 22 },
});
