import { useCallback, useEffect } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCard } from '@/api';
import { som } from '@/lib/format';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Icon } from './icons';
import { LoadState } from './parts';
import { GlassButton } from './Press';
import { QrCode } from './QrCode';
import { T } from './Text';

const SPRING = { mass: 1, damping: 30, stiffness: 280, reduceMotion: ReduceMotion.System };

/** The card at the till: the code as large as the screen allows, the balance and what to do with it. */
export function QrSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const t = useStrings();
  const card = useCard();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shift = useSharedValue(height);

  useEffect(() => { shift.value = withSpring(0, SPRING); }, [shift]);

  const close = useCallback(() => {
    shift.value = withTiming(height, { duration: 240 }, () => scheduleOnRN(onClose));
  }, [height, onClose, shift]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [close]);

  const pan = Gesture.Pan()
    .activeOffsetY(12)
    .onUpdate((e) => { shift.value = Math.max(e.translationY, 0); })
    .onEnd((e) => {
      if (e.translationY > 110 || e.velocityY > 900) scheduleOnRN(close);
      else shift.value = withSpring(0, SPRING);
    });

  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const side = Math.min(width - layout.margin * 2, 380, height * 0.52);

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityViewIsModal
        style={[StyleSheet.absoluteFill, styles.page, { paddingTop: insets.top + layout.headerTop, paddingBottom: insets.bottom + 20 }, moved]}
      >
        <View style={styles.top}>
          <GlassButton radius={layout.headerHeight / 2} label={t.close} onPress={close} style={styles.round}>
            <Icon name="close" size={22} weight={2} />
          </GlassButton>
          <T variant="title" accessibilityRole="header">{t.card}</T>
          <View style={styles.round} />
        </View>

        <View style={styles.middle}>
          {card.data ? (
            <>
              <QrCode value={card.data.qr} size={side} radius={28} />
              <T soft style={styles.number} selectable>{card.data.number}</T>
            </>
          ) : <LoadState failed={card.isError} onRetry={() => void card.refetch()} />}
        </View>

        <View style={styles.balance}>
          {card.data ? <T variant="amount" adjustsFontSizeToFit numberOfLines={1}>{som(card.data.balance)}</T> : null}
          <T variant="small" soft style={styles.hint}>{t.qrHint}</T>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const useStyles = makeStyles((colors) => ({
  page: { backgroundColor: colors.page, alignItems: 'center', paddingHorizontal: layout.margin },
  top: { width: '100%', maxWidth: layout.maxWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  number: { marginTop: 14, letterSpacing: 1, fontVariant: ['tabular-nums'] },
  balance: {
    width: '100%', maxWidth: 380, alignItems: 'center', gap: 2, backgroundColor: colors.card, borderRadius: layout.radius,
    paddingVertical: 16, paddingHorizontal: 20,
  },
  hint: { textAlign: 'center' },
}));
