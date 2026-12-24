import { useCallback, useEffect } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isDemo, useCard, useDemoPurchase, useNewPurchase, usePlace } from '@/api';
import { number, som } from '@/lib/format';
import { screens } from '@/navigation/ref';
import { makeStyles, useSettings } from '@/settings';
import { fonts, layout } from '@/theme';
import { Icon } from './icons';
import { LoadState, Pill, Tile } from './parts';
import { GlassButton } from './Press';
import { QrCode } from './QrCode';
import { CodeBones } from './Skeleton';
import { T } from './Text';

const SPRING = { mass: 1, damping: 30, stiffness: 280, reduceMotion: ReduceMotion.System };

/** The card at the till: the code as large as the screen allows, the balance and what to do with it. */
export function QrSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const { t, lang } = useSettings();
  const card = useCard();
  const { place } = usePlace();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shift = useSharedValue(height);

  useEffect(() => { shift.value = withSpring(0, SPRING); }, [shift]);

  const close = useCallback(() => {
    shift.value = withTiming(height, { duration: 240 }, () => scheduleOnRN(onClose));
  }, [height, onClose, shift]);

  // The check is closed: the card slides away, and under it is what has been bought.
  const purchase = useNewPurchase();
  const buy = useDemoPurchase(lang);
  useEffect(() => {
    if (!purchase) return;
    if (screens.isReady()) screens.navigate('Paid', { purchase });
    close();
  }, [close, purchase]);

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
  const side = Math.min(width - layout.margin * 2, 380, height * 0.52 - (place ? 36 : 0));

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
              <QrCode value={card.data.qr} size={side} radius={28} label={t.qrCode} />
              <T style={styles.number} selectable>{card.data.number}</T>
            </>
          ) : <LoadState failed={card.isError} onRetry={() => void card.refetch()}><CodeBones size={side} /></LoadState>}
        </View>

        <View style={styles.balance}>
          {place ? (
            <View style={styles.place}>
              <Tile name={place.name} logo={place.logo} round={28} />
              <T variant="smallStrong" numberOfLines={1} style={styles.shrink}>{place.name}</T>
            </View>
          ) : null}
          {card.data ? <T variant="amount" adjustsFontSizeToFit numberOfLines={1}>{place?.discountPercent ? t.discount(number(place.discountPercent)) : som((place ?? card.data).balance)}</T> : null}
          <T variant="small" soft style={styles.hint}>{t.qrHint}</T>
          {isDemo() ? <View style={styles.trial}><Pill label={t.trial} onPress={buy} /></View> : null}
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
  number: { ...fonts.medium, marginTop: 12, fontSize: 26, lineHeight: 34, letterSpacing: 2, fontVariant: ['tabular-nums'] },
  balance: {
    width: '100%', maxWidth: 380, alignItems: 'center', gap: 2, backgroundColor: colors.card, borderRadius: layout.radius,
    paddingVertical: 16, paddingHorizontal: 20,
  },
  place: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  shrink: { flexShrink: 1 },
  hint: { textAlign: 'center' },
  trial: { marginTop: 10 },
}));
