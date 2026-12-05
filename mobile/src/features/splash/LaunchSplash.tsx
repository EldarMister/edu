/**
 * The EDU POS launch animation (PWA: frontend/src/features/splash/edu-splash.js + edu-splash.css), drawn over the
 * app with Reanimated and react-native-svg. Always dark, whatever the app's theme. Mounted once in App, after the
 * app tree, which keeps loading underneath, hidden from accessibility.
 *
 * Hand-over: the system splash (expo-splash-screen, app.json) shows the same e on the same background. It stays
 * until the overlay has laid out its first frame with the e at exactly that place, then fades out over it in
 * 120 ms; the e starts moving at 300 ms.
 *
 * The animation runs on a frame clock (advanceClock): the first frames after the hand-over are the slow ones, the
 * app underneath being drawn for the first time, and none of its phases may be skipped.
 */
import React from 'react';
import { AccessibilityInfo, Dimensions, Platform, StatusBar, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  runOnJS, useAnimatedStyle, useFrameCallback, useSharedValue, type FrameInfo, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { BRAND, E_BOX, E_PATH, REST_PATH, WORD } from './brand';
import { launchSplash, type SplashPhase } from './controller';
import {
  SPLASH_MS, SYSTEM_SPLASH_FADE_MS, advanceClock, splashFrame, splashLayout, type Point, type SplashLayout,
} from './timeline';

/** AccessibilityInfo answers in a few ms; the animation waits for it at most this long. */
const REDUCED_MOTION_WAIT_MS = 300;
/** The overlay never laid out (it should within a frame): let the system splash go anyway. */
const SYSTEM_SPLASH_MAX_MS = 4000;
const LABEL = 'edupos. Касса и учёт. Сделано в Кыргызстане';

let systemSplashHidden = false;

/** Called from the UI thread: the last frame of the animation is drawn. */
function onAnimationEnd() {
  launchSplash.elapsed();
}

/** Call once at startup, before the first render: the system splash waits for the animation's first frame. */
export function holdSystemSplash() {
  try {
    void SplashScreen.preventAutoHideAsync().catch(() => undefined);
    SplashScreen.setOptions({ duration: SYSTEM_SPLASH_FADE_MS, fade: true });
  } catch {
    // No native splash module (tests, Expo Go): nothing to hold.
  }
  setTimeout(hideSystemSplash, SYSTEM_SPLASH_MAX_MS);
}

function hideSystemSplash() {
  if (systemSplashHidden) return;
  systemSplashHidden = true;
  try {
    SplashScreen.hide();
  } catch {
    // Already gone or not available.
  }
}

/**
 * Centre of the system splash's e in overlay coordinates: the middle of the screen. On Android the overlay starts
 * below the status bar (not translucent, app.json androidStatusBar).
 */
function systemMark(width: number): Point {
  const top = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
  return { x: width / 2, y: Dimensions.get('screen').height / 2 - top };
}

export function LaunchSplash() {
  const { phase } = React.useSyncExternalStore(launchSplash.subscribe, launchSplash.getSnapshot);
  React.useEffect(() => {
    if (!launchSplash.start()) {
      hideSystemSplash();
      return undefined;
    }
    return () => launchSplash.dispose();
  }, []);
  React.useEffect(() => {
    if (phase === 'done') hideSystemSplash();
  }, [phase]);
  return phase === 'done' ? null : <SplashOverlay phase={phase} />;
}

function SplashOverlay({ phase }: { phase: SplashPhase }) {
  const time = useSharedValue(0);
  const ended = useSharedValue(false);
  const tick = React.useCallback((frame: FrameInfo) => {
    'worklet';
    if (ended.value) return;
    const next = advanceClock(time.value, frame.timeSincePreviousFrame);
    time.value = next;
    if (next >= SPLASH_MS) {
      ended.value = true;
      runOnJS(onAnimationEnd)();
    }
  }, [time, ended]);
  // Registered once (a new callback would re-register and restart the frame count); started on the first frame.
  const clock = useFrameCallback(tick, false);
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null);
  const [reduced, setReduced] = React.useState<boolean | null>(null);
  const started = React.useRef(false);
  const layout = React.useMemo(
    () => (size ? splashLayout(size.width, size.height, systemMark(size.width)) : null),
    [size],
  );

  React.useEffect(() => {
    let alive = true;
    const initial = (value: boolean) => {
      if (alive) setReduced((current) => current ?? value);
    };
    AccessibilityInfo.isReduceMotionEnabled().then(initial, () => initial(false));
    const fallback = setTimeout(() => initial(false), REDUCED_MOTION_WAIT_MS);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      if (alive) setReduced(value);
    });
    return () => {
      alive = false;
      clearTimeout(fallback);
      subscription.remove();
    };
  }, []);

  // Reduced motion (at start or switched on later): the finished logo, still.
  React.useEffect(() => {
    if (!reduced || phase === 'idle') return;
    clock.setActive(false);
    ended.value = true;
    time.value = SPLASH_MS;
    launchSplash.setReducedMotion(true);
  }, [reduced, phase, time, ended, clock]);

  // First frame laid out: hand over from the system splash and start the 2 s.
  React.useEffect(() => {
    if (!layout || reduced === null || phase === 'idle' || started.current) return;
    started.current = true;
    if (!reduced) {
      time.value = 0;
      ended.value = false;
      clock.setActive(true);
    }
    hideSystemSplash();
    launchSplash.begin();
  }, [layout, reduced, phase, time, ended, clock]);

  const onLayout = React.useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) => (current && current.width === width && current.height === height ? current : { width, height }));
  }, []);

  return (
    <View style={styles.root} onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={LABEL}
      accessibilityViewIsModal importantForAccessibility="yes">
      <StatusBar barStyle="light-content" backgroundColor={BRAND.top} />
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="edu-splash-bg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={BRAND.top} />
            <Stop offset="0.5" stopColor={BRAND.middle} />
            <Stop offset="1" stopColor={BRAND.bottom} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#edu-splash-bg)" />
      </Svg>
      {layout ? <Composition layout={layout} time={time} /> : null}
    </View>
  );
}

function Composition({ layout, time }: { layout: SplashLayout; time: SharedValue<number> }) {
  const markStyle = useAnimatedStyle(() => {
    const f = splashFrame(layout, time.value);
    return {
      opacity: f.eOpacity,
      transform: [
        { translateX: f.eX - layout.markWidth / 2 },
        { translateY: f.eY - layout.markHeight / 2 },
        { scale: f.eWidth / layout.markWidth },
      ],
    };
  }, [layout]);
  const revealStyle = useAnimatedStyle(() => ({ width: layout.wordWidth * splashFrame(layout, time.value).revealEdge }), [layout]);
  const captionStyle = useAnimatedStyle(() => {
    const f = splashFrame(layout, time.value);
    return { opacity: f.captionOpacity, transform: [{ translateY: f.captionShift }] };
  }, [layout]);
  const footerStyle = useAnimatedStyle(() => ({ opacity: splashFrame(layout, time.value).footerOpacity }), [layout]);

  const captionLine = Math.round(layout.captionSize * 1.25);
  const footerLine = Math.round(layout.footerSize * 1.3);
  // Centre at 94.6% of the height, raised above the bottom safe area (gesture bar, home indicator).
  const safeBottom = initialWindowMetrics?.insets.bottom ?? 0;
  const footerCenter = Math.min(0.946 * layout.height, layout.height - safeBottom - 18);
  return (
    <>
      <Animated.View style={[styles.reveal, { left: layout.wordLeft, top: layout.wordTop, height: layout.wordHeight }, revealStyle]}>
        <Svg width={layout.wordWidth} height={layout.wordHeight} viewBox={`0 0 ${WORD.width} ${WORD.height}`}>
          <Path d={REST_PATH} transform={`translate(${WORD.restX}, 0)`} fill={BRAND.light} fillRule="evenodd" />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.mark, { width: layout.markWidth, height: layout.markHeight }, markStyle]}>
        <Svg width="100%" height="100%" viewBox={`${E_BOX.x} ${E_BOX.y} ${E_BOX.width} ${E_BOX.height}`}>
          <Path d={E_PATH} fill={BRAND.blue} fillRule="evenodd" />
        </Svg>
      </Animated.View>
      <Animated.Text allowFontScaling={false} numberOfLines={1}
        style={[styles.caption, { top: layout.captionY - captionLine / 2, fontSize: layout.captionSize, lineHeight: captionLine }, captionStyle]}>
        Касса и учёт
      </Animated.Text>
      <Animated.Text allowFontScaling={false} numberOfLines={1}
        style={[styles.footer, { top: footerCenter - footerLine / 2, fontSize: layout.footerSize, lineHeight: footerLine }, footerStyle]}>
        Сделано в Кыргызстане
      </Animated.Text>
    </>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, zIndex: 1000, backgroundColor: BRAND.middle, overflow: 'hidden' },
  mark: { position: 'absolute', left: 0, top: 0 },
  reveal: { position: 'absolute', overflow: 'hidden' },
  caption: {
    position: 'absolute', left: 16, right: 16, textAlign: 'center', color: BRAND.caption, fontWeight: '500', letterSpacing: 0.2,
  },
  footer: {
    position: 'absolute', left: 16, right: 16, textAlign: 'center', color: BRAND.footer, fontWeight: '400', letterSpacing: 0.15,
  },
});
