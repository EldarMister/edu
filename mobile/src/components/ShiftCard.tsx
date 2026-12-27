import React from 'react';
import { AppState, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Card } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, useTillBlock } from '@/theme';
import { timeHM } from '@/utils/format';

/** «00:12:05» since the shift start (PWA ShiftElapsed). */
export function shiftElapsedClock(startedAt: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)) || 0;
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
}

/** Port of PWA features/settings/ShiftCard.tsx. */
export function ShiftCard({ startedAt, busy, onAction, showElapsed = false }: {
  startedAt?: string;
  busy: boolean;
  onAction: () => void;
  showElapsed?: boolean;
}) {
  const t = useT();
  const till = !!useTillBlock();
  const label = showElapsed && startedAt ? null : t(startedAt ? 'Закончить смену' : 'Начать смену');
  return <Card style={styles.card}>
    <View style={styles.head}>
      <Text style={styles.title} translate>Смена</Text>
      {!showElapsed ? <View style={[styles.pill, { backgroundColor: startedAt ? colors.successSoft : colors.background }]}>
        <Text style={[styles.pillText, { color: startedAt ? colors.success : colors.textMuted }]} translate>
          {startedAt ? 'Смена активна' : 'Не начата'}
        </Text>
      </View> : null}
    </View>
    {startedAt ? <View style={styles.row}>
      <Text style={styles.muted} translate>Начало</Text>
      <Text style={styles.value}>{timeHM(startedAt)}</Text>
    </View> : null}
    <FastPressable accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={onAction}
      accessibilityLabel={label ?? t('Завершить смену')} style={[styles.button, till && styles.buttonTill, busy && styles.disabled]}>
      {busy ? <ActivityIndicator color={colors.white} /> : label ? <Text style={[styles.buttonText, till && styles.buttonTextTill]}>{label}</Text> : <>
        <Text style={[styles.buttonText, till && styles.buttonTextTill]} translate>Завершить смену</Text>
        <ShiftElapsed startedAt={startedAt!} />
      </>}
    </FastPressable>
  </Card>;
}

export function ShiftElapsed({ startedAt, style }: { startedAt: string; style?: StyleProp<TextStyle> }) {
  const [now, setNow] = React.useState(Date.now);
  const till = !!useTillBlock();
  const t = useT();
  React.useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 1000);
    const visibility = AppState.addEventListener('change', update);
    return () => {
      clearInterval(timer);
      visibility.remove();
    };
  }, []);
  return <Text style={[styles.buttonText, till && styles.buttonTextTill, styles.clock, style]} accessibilityLabel={t('Время в смене')}>{shiftElapsedClock(startedAt, now)}</Text>;
}

const styles = StyleSheet.create({
  card: { padding: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  pill: { borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 4 },
  pillText: { fontSize: fontSize.xs, fontWeight: '500' },
  row: { marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  value: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  button: { marginTop: 16, height: 48, borderRadius: radius.md, backgroundColor: colors.primary, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 20 },
  disabled: { opacity: 0.5 },
  buttonText: { color: colors.white, fontSize: fontSize.base, fontWeight: '500' },
  clock: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  // pos.css .shift-action.
  buttonTill: { height: 52, borderRadius: 6 },
  buttonTextTill: { fontSize: 16 },
});
