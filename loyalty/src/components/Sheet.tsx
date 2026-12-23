import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Icon } from './icons';
import { GlassButton } from './Press';

const SPRING = { mass: 1, damping: 30, stiffness: 280, reduceMotion: ReduceMotion.System };
/** What is left of the screen above the tallest sheet. */
const ABOVE = 28;

/** Comes up from the bottom as tall as its contents, up to almost the whole screen. A swipe down, a tap above it or the cross closes it. */
export function Sheet({ label, about, onClose, children }: {
  label: string;
  /** What it is about now: when this changes, the sheet starts from its beginning. */
  about?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const t = useStrings();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shift = useSharedValue(height);
  const scrolled = useSharedValue(0);
  const from = useSharedValue(0);
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => { shift.value = withSpring(0, SPRING); }, [shift]);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [about]);
  const close = useCallback(() => {
    shift.value = withTiming(height, { duration: 240 }, () => scheduleOnRN(onClose));
  }, [height, onClose, shift]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [close]);

  // The same finger scrolls the contents and, once they are at their beginning, pulls the sheet down.
  const inside = Gesture.Native();
  const pan = Gesture.Pan()
    .activeOffsetY(12)
    .failOffsetX([-24, 24])
    .simultaneousWithExternalGesture(inside)
    .onUpdate((e) => {
      if (scrolled.value > 0 && shift.value === 0) from.value = e.translationY;
      else shift.value = Math.max(e.translationY - from.value, 0);
    })
    .onEnd((e) => {
      const pulled = shift.value;
      if (pulled > 110 || (pulled > 12 && e.velocityY > 900)) scheduleOnRN(close);
      else shift.value = withSpring(0, SPRING);
    })
    .onFinalize(() => { from.value = 0; });

  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const dimmed = useAnimatedStyle(() => ({ opacity: interpolate(shift.value, [0, height * 0.7], [1, 0], 'clamp') }));

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, dimmed]}>
        <Pressable accessibilityLabel={t.close} accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <GestureDetector gesture={pan} touchAction="pan-y">
        <Animated.View role="dialog" aria-label={label} accessibilityViewIsModal style={[styles.sheet, { maxHeight: height - insets.top - ABOVE }, moved]}>
          <GestureDetector gesture={inside} touchAction="pan-y">
            <ScrollView
              ref={scroll}
              bounces={false}
              overScrollMode="never"
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={({ nativeEvent }) => { scrolled.value = Math.max(nativeEvent.contentOffset.y, 0); }}
              style={styles.scroll}
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            >
              {children}
            </ScrollView>
          </GestureDetector>
          <GlassButton radius={layout.headerHeight / 2} label={t.close} onPress={close} style={styles.close}>
            <Icon name="close" size={22} weight={2} />
          </GlassButton>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  scrim: { backgroundColor: colors.scrim },
  sheet: {
    position: 'absolute', bottom: 0, width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center',
    backgroundColor: colors.page, borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden',
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  close: { position: 'absolute', top: 12, right: 12, width: layout.headerHeight, height: layout.headerHeight },
}));
