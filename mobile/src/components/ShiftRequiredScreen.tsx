import { View, SafeAreaView } from '@/components/themed';
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import { Text } from '@/components/typography';

import { FastPressable } from '@/components/FastPressable';
import { ShiftStartAnimation, type ShiftAnimState } from './ShiftStartAnimation';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useStartShift } from '@/services/api/waiter';
import { useShiftStartRequest } from '@/services/api/shift-request';
import { useNotifications } from '@/store/notifications';
import { apiError } from '@/lib/api';

const TEXT: Record<ShiftAnimState, { title: string; subtitle: string }> = {
  idle: { title: 'Смена не начата', subtitle: 'Начните смену, чтобы принимать заказы.' },
  loading: { title: 'Проверяем данные…', subtitle: 'Это займёт несколько секунд' },
  success: { title: 'Смена начата', subtitle: '' },
};

const MIN_LOADING_MS = 1450;
const SUCCESS_HOLD_MS = 680;
const FADE_MS = 260;

/**
 * Экран «Смена не начата» под рабочей шапкой (как в PWA ShiftGate):
 * белый overlay над рабочей областью. Логотип EP с мягким свечением выше центра,
 * текстовый блок под ним, крупная синяя кнопка «Начать смену» внизу.
 *
 * onBusyChange(true) — запуск пошёл: родитель удерживает экран до конца анимации успеха;
 * onBusyChange(false) — можно показать рабочие вкладки (после анимации либо при ошибке).
 */
export function ShiftRequiredScreen({
  onBusyChange,
  bottomSafe = true,
  startShift: startStaffShift,
  request: requestStatus,
  idleSubtitle = TEXT.idle.subtitle,
}: {
  onBusyChange: (busy: boolean) => void;
  bottomSafe?: boolean;
  /** PWA WorkShiftGate passes its own /staff/shifts/start request; the waiter uses /waiter/shifts/start. */
  startShift?: () => Promise<object | null>;
  request?: 'pending' | 'rejected';
  /** PWA idleSubtitle: «Начните смену, чтобы приступить к работе.» outside the terminal. */
  idleSubtitle?: string;
}) {
  const [phase, setPhase] = React.useState<ShiftAnimState>('idle');
  const startShift = useStartShift();
  const ownRequest = useShiftStartRequest(!startStaffShift);
  const request = { data: startStaffShift ? (requestStatus ? { status: requestStatus } : null) : ownRequest.data };
  const pushToast = useNotifications((s) => s.push);

  const fade = React.useRef(new Animated.Value(1)).current;
  const btnScale = React.useRef(new Animated.Value(1)).current;
  const successTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    },
    [],
  );

  // Успех: выдержать паузу и плавно убрать экран (родитель покажет выбранный раздел).
  React.useEffect(() => {
    if (phase !== 'success') return;
    const timer = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: true }).start(() =>
        onBusyChange(false),
      );
    }, SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [phase, fade, onBusyChange]);

  const beginLoading = () => {
    onBusyChange(true);
    setPhase('loading');
    const startedAt = Date.now();
    const handlers = {
      onSuccess: (shift: object | null) => {
        if (!shift) {
          setPhase('idle');
          onBusyChange(false);
          return;
        }
        const remaining = Math.max(MIN_LOADING_MS - (Date.now() - startedAt), 0);
        successTimerRef.current = setTimeout(() => {
          successTimerRef.current = null;
          setPhase('success');
        }, remaining);
      },
      onError: (err: unknown) => {
        if (successTimerRef.current) {
          clearTimeout(successTimerRef.current);
          successTimerRef.current = null;
        }
        setPhase('idle');
        onBusyChange(false);
        pushToast({
          message: apiError(err),
          type: 'error',
          at: new Date().toISOString(),
        });
      },
    };
    if (startStaffShift) startStaffShift().then(handlers.onSuccess, handlers.onError);
    else startShift.mutate(undefined, handlers);
  };

  const onStart = () => {
    if (phase !== 'idle') return;
    Animated.timing(btnScale, { toValue: 0.97, duration: 90, useNativeDriver: true }).start(() => {
      Animated.timing(btnScale, { toValue: 1, duration: 120, useNativeDriver: true }).start();
      beginLoading();
    });
  };

  const waiting = phase === 'idle' && request.data?.status === 'pending';
  const title = waiting ? 'Ожидается подтверждение' : TEXT[phase].title;
  const subtitle = waiting ? 'Запрос отправлен ответственному за смены.' : phase === 'idle' && request.data?.status === 'rejected'
    ? 'Запрос отклонён. Можно отправить его снова.' : phase === 'idle' ? idleSubtitle : TEXT[phase].subtitle;

  return (
    <SafeAreaView style={styles.safe} edges={bottomSafe ? ['bottom'] : []}>
      <Animated.View style={[styles.root, { opacity: fade }]}>
        {/* Верхний блок: логотип со свечением + текст, как в PWA ShiftRequiredScreen. */}
        <View style={styles.content}>
          <ShiftStartAnimation state={phase} />
          <Text style={styles.title} translate>{title}</Text>
          {subtitle ? <Text style={styles.subtitle} translate>{subtitle}</Text> : null}
        </View>

        {/* Кнопка в нижней части экрана */}
        <View style={styles.footer}>
          {phase === 'idle' && !waiting ? (
            <Animated.View style={{ transform: [{ scale: btnScale }] }}>
              <FastPressable style={styles.button} onPress={onStart}>
                <Text style={styles.buttonText} translate>Начать смену</Text>
              </FastPressable>
            </Animated.View>
          ) : null}
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  root: { flex: 1 },
  content: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
  },
  title: {
    marginTop: spacing.xxl,
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: fontSize.base,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  footer: {
    width: '100%',
    maxWidth: 384,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    minHeight: 48 + spacing.xl,
    justifyContent: 'flex-end',
  },
  button: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: colors.white, fontWeight: '700', fontSize: fontSize.md },
});
