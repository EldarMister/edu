/**
 * The approved EDU POS launch animation (PWA: frontend/src/features/splash/edu-splash.js + edu-splash.css),
 * drawn over the app with Reanimated. Clip-path is replaced by overflow-hidden windows of the same size.
 * Mounted once in App, after the app tree, which stays mounted and hidden from accessibility underneath.
 */
import React from 'react';
import { AccessibilityInfo, Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing, ReduceMotion, cancelAnimation, runOnJS, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/store/theme';
import { launchSplash, type SplashPhase } from './controller';
import {
  E_SHARE, LOCKUP, MARK, SPLASH_ANIMATION_MS, SPLASH_BACKGROUND, SPLASH_BACKGROUND_DARK, SPLASH_BLUE, SPLASH_EXIT_MS, WORDMARK, splashFrame,
} from './timeline';

const MARK_SOURCE = require('../../../assets/splash/ep-mark.png');
const WORDMARK_SOURCE = require('../../../assets/splash/edu-pos-wordmark.webp');
/** The wordmark is ink on white, so dark mode has its own asset: the same ink on the dark background. */
const WORDMARK_DARK_SOURCE = require('../../../assets/splash/edu-pos-wordmark-dark.webp');
/** Images not drawable by then: the text logo stands in, as in the PWA. */
const ASSET_WAIT_MS = 2000;
const IMAGE_KEYS = ['wordmark', 'e', 'p'] as const;
/** AccessibilityInfo answers in a few ms; the lockup stays invisible until then, at most this long. */
const REDUCED_MOTION_WAIT_MS = 300;
/** CSS `ease-out`, the PWA's opacity transition. */
const EXIT_EASING = Easing.bezier(0, 0, 0.58, 1);

const markVisualDone = () => launchSplash.visualDone();

export function LaunchSplash({ onRetry }: { onRetry?: () => void }) {
  const { phase, slow } = React.useSyncExternalStore(launchSplash.subscribe, launchSplash.getSnapshot);
  React.useEffect(() => { launchSplash.setRetryHandler(onRetry); }, [onRetry]);
  React.useEffect(() => {
    if (!launchSplash.start()) return undefined;
    return () => launchSplash.dispose();
  }, []);
  return phase === 'done' ? null : <SplashOverlay phase={phase} slow={slow} />;
}

function SplashOverlay({ phase, slow }: { phase: SplashPhase; slow: boolean }) {
  const time = useSharedValue(0);
  const opacity = useSharedValue(1);
  const frame = useDerivedValue(() => splashFrame(time.value));
  const [reduced, setReduced] = React.useState<boolean | null>(null);
  const [assets, setAssets] = React.useState<'loading' | 'ready' | 'failed'>('loading');
  const loaded = React.useRef(new Set<string>());
  const started = React.useRef(false);
  const errorTitle = React.useRef<Text>(null);
  // Same theme as the app underneath: the system one until a saved choice loads.
  const dark = useTheme((state) => state.theme) === 'dark';
  const background = { backgroundColor: dark ? SPLASH_BACKGROUND_DARK : SPLASH_BACKGROUND };

  React.useEffect(() => {
    let alive = true;
    const initial = (value: boolean) => {
      if (!alive) return;
      if (value) time.value = SPLASH_ANIMATION_MS;
      setReduced((current) => current ?? value);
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
  }, [time]);

  React.useEffect(() => {
    const timer = setTimeout(() => setAssets((current) => current === 'loading' ? 'failed' : current), ASSET_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const onImageLoad = React.useCallback((key: string) => {
    loaded.current.add(key);
    if (loaded.current.size === IMAGE_KEYS.length) setAssets((current) => current === 'loading' ? 'ready' : current);
  }, []);
  const onImageError = React.useCallback(() => setAssets((current) => current === 'loading' ? 'failed' : current), []);

  // Reduced motion (at start or switched on later): the last frame at once, no fade.
  React.useEffect(() => {
    if (reduced === null) return;
    launchSplash.setReducedMotion(reduced);
    if (!reduced) return;
    cancelAnimation(time);
    time.value = SPLASH_ANIMATION_MS;
  }, [reduced, time]);

  React.useEffect(() => {
    if (reduced === null || assets === 'loading') return;
    if (assets === 'failed' || reduced) {
      markVisualDone();
      return;
    }
    if (started.current) return;
    started.current = true;
    time.value = 0;
    time.value = withTiming(SPLASH_ANIMATION_MS, { duration: SPLASH_ANIMATION_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
      (finished) => { if (finished) runOnJS(markVisualDone)(); });
  }, [reduced, assets, time]);

  React.useEffect(() => {
    if (phase === 'exiting') {
      opacity.value = withTiming(0, { duration: SPLASH_EXIT_MS, easing: EXIT_EASING, reduceMotion: ReduceMotion.Never });
    } else if (phase === 'timeout') {
      cancelAnimation(time);
      // A retry waits on the finished composition.
      time.value = SPLASH_ANIMATION_MS;
      const id = setTimeout(() => {
        if (errorTitle.current) AccessibilityInfo.sendAccessibilityEvent(errorTitle.current, 'focus');
      }, 0);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [phase, opacity, time]);

  const rootStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const badgeStyle = useAnimatedStyle(() => {
    const f = frame.value;
    return { width: f.size, height: f.size, left: f.inset, top: f.inset, borderRadius: f.radius, transform: [{ translateX: f.slotLeft }] };
  });
  const eStyle = useAnimatedStyle(() => ({ height: MARK.height * frame.value.e }));
  const pStyle = useAnimatedStyle(() => ({ height: MARK.height * frame.value.p }));
  const wordWindowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: frame.value.wordLeft }] }));
  const wordStyle = useAnimatedStyle(() => ({ transform: [{ translateX: frame.value.wordShift }] }));

  const timeout = phase === 'timeout';
  const textLogo = assets === 'failed' && !timeout;
  return (
    <Animated.View style={[styles.root, background, rootStyle]}
      accessibilityViewIsModal importantForAccessibility="yes">
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={background.backgroundColor} />
      <View style={styles.stage}>
        <View style={[styles.lockup, reduced === null && styles.hidden, (textLogo || timeout) && styles.gone]}
          accessible={!textLogo && !timeout} accessibilityRole="image" accessibilityLabel="EDU POS">
          <Animated.View style={[styles.wordWindow, background, wordWindowStyle]}>
            <Animated.Image source={dark ? WORDMARK_DARK_SOURCE : WORDMARK_SOURCE} style={[styles.wordmark, wordStyle]} fadeDuration={0}
              onLoad={() => onImageLoad('wordmark')} onError={onImageError} />
          </Animated.View>
          <Animated.View style={[styles.badge, badgeStyle]}>
            <View style={styles.monogram}>
              <Animated.View style={[styles.letterE, eStyle]}>
                <Image source={MARK_SOURCE} style={styles.markE} fadeDuration={0}
                  onLoad={() => onImageLoad('e')} onError={onImageError} />
              </Animated.View>
              <Animated.View style={[styles.letterP, pStyle]}>
                <Image source={MARK_SOURCE} style={styles.markP} fadeDuration={0}
                  onLoad={() => onImageLoad('p')} onError={onImageError} />
              </Animated.View>
            </View>
          </Animated.View>
        </View>
        {textLogo ? <Text style={[styles.textLogo, dark && styles.darkTitle]} accessibilityRole="image" accessibilityLabel="EDU POS">EDU POS</Text> : null}
        {timeout ? (
          <View style={styles.error}>
            <Text ref={errorTitle} accessibilityRole="header" style={[styles.errorTitle, dark && styles.darkTitle]}>Не удалось загрузить EDU POS</Text>
            <Text style={[styles.errorText, dark && styles.darkText]}>Приложение не ответило. Попробуйте загрузить его ещё раз.</Text>
            <Pressable accessibilityRole="button" onPress={() => launchSplash.retry()}
              style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}>
              <Text style={styles.retryText}>Повторить загрузку</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <Text style={[styles.status, dark && styles.darkText]} accessibilityLiveRegion="polite">
        {slow && !timeout ? 'Загрузка занимает больше времени…' : ''}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, zIndex: 1000, backgroundColor: SPLASH_BACKGROUND },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 24, paddingHorizontal: 16 },
  hidden: { opacity: 0 },
  gone: { display: 'none' },
  lockup: { width: LOCKUP.width, height: LOCKUP.height },
  badge: { position: 'absolute', zIndex: 2, overflow: 'hidden', backgroundColor: SPLASH_BLUE },
  monogram: {
    position: 'absolute', left: '50%', top: '50%', width: MARK.width, height: MARK.height,
    marginLeft: -MARK.width / 2, marginTop: -MARK.height / 2,
  },
  // E: the left 51% of the mark, shown from its top edge down.
  letterE: { position: 'absolute', left: 0, top: 0, width: MARK.width * E_SHARE, overflow: 'hidden' },
  markE: { position: 'absolute', left: 0, top: 0, width: MARK.width, height: MARK.height },
  // P: the right 49%, shown from its bottom edge up.
  letterP: { position: 'absolute', left: MARK.width * E_SHARE, bottom: 0, width: MARK.width * (1 - E_SHARE), overflow: 'hidden' },
  markP: { position: 'absolute', left: -MARK.width * E_SHARE, bottom: 0, width: MARK.width, height: MARK.height },
  wordWindow: {
    position: 'absolute', zIndex: 1, left: 0, top: 0, width: WORDMARK.width, height: LOCKUP.height,
    overflow: 'hidden', backgroundColor: SPLASH_BACKGROUND,
  },
  wordmark: { position: 'absolute', left: 0, top: WORDMARK.top, width: WORDMARK.width, height: WORDMARK.height },
  textLogo: { fontSize: 32, fontWeight: '700', letterSpacing: 0.64, color: '#081532' },
  status: {
    position: 'absolute', left: 20, right: 20, top: '50%', marginTop: 78,
    color: '#525f76', fontSize: 14, lineHeight: 21, textAlign: 'center',
  },
  error: { width: '100%', maxWidth: 350, alignItems: 'center' },
  errorTitle: { marginBottom: 14, fontSize: 23, lineHeight: 29, fontWeight: '600', color: '#081532', textAlign: 'center' },
  errorText: { marginBottom: 24, color: '#525f76', fontSize: 16, lineHeight: 24, textAlign: 'center' },
  retry: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 14, backgroundColor: '#0061d9', justifyContent: 'center' },
  retryPressed: { backgroundColor: '#004faf' },
  retryText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  darkTitle: { color: '#F1F5F9' },
  darkText: { color: '#94A3B8' },
});
