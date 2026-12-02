import React from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '@/lib/i18n';
import type { RadioState } from './types';

/** Кастомная PNG-иконка рации (белая) — как на PWA (/рация.png). */
const RADIO_ICON = require('../../../assets/radio-icon.png');
const POSITION_STORAGE_KEY = 'edu-pos:ptt-button-position';
const SIZE = 56;
const EDGE = 8;
// How far a docked button slides past the screen edge. The PWA hides 40 of 56. Android keeps a 32 px
// grip: a tap opens the radio, and a drag that starts upwards or downwards pulls it out (a flat sideways
// pull from the very edge belongs to the system back gesture).
const DOCK_TRAVEL = Platform.OS === 'android' ? 32 : 40;
const DOCK_ICON_INSET = (DOCK_TRAVEL - EDGE) / 2;
const IDLE_DOCK_MS = 5000;
// Dropped against the edge, or thrown toward it, the button tucks in at once instead of waiting.
const DOCK_DROP_GAP = 14;
const DOCK_FLING_VELOCITY = 900;
const MOVE = Easing.bezier(0.22, 1, 0.36, 1);

// Fractions of the available travel. Only the drag preview can sit between the two edges.
type LauncherPosition = { x: number; y: number };
type DockPosition = { x: 0 | 1; y: number };

function nearestDock({ x, y }: LauncherPosition): DockPosition {
  return { x: x < 0.5 ? 0 : 1, y };
}

let savedPosition: DockPosition | null = null;
let positionLoaded: Promise<DockPosition | null> | null = null;
function loadLauncherPosition() {
  positionLoaded ??= AsyncStorage.getItem(POSITION_STORAGE_KEY).then((raw) => {
    const position = JSON.parse(raw ?? 'null');
    if (position && [position.x, position.y].every((value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1)) {
      savedPosition = nearestDock(position);
    }
    return savedPosition;
  }).catch(() => savedPosition);
  return positionLoaded;
}

// Survives the launcher being remounted or hidden (dialogs, payment, order screens): once tucked into the edge,
// the button stays there until the user taps or drags it.
let launcherDocked = false;

// Angle 0 points away from the screen edge the button is docked to, negative angles point up.
const LAUNCHER_BUBBLES = [
  { angle: -82, distance: 52, size: 6, delay: 0 },
  { angle: -48, distance: 58, size: 4, delay: 420 },
  { angle: -20, distance: 50, size: 5, delay: 860 },
  { angle: -66, distance: 64, size: 3, delay: 1280 },
  { angle: -32, distance: 46, size: 5, delay: 1700 },
  { angle: -98, distance: 44, size: 4, delay: 2120 },
];

export type LauncherPalette = { circle: string; bubble: string; shadow: string };

/**
 * Плавающая кнопка рации — порт PWA RadioLauncher: перетаскивается в любую высоту
 * и прилипает к ближайшему краю (позиция сохраняется), через 5 с прячется в край,
 * при переносе наклоняется по скорости и «приземляется» с пружинкой; во время речи
 * от неё всплывают лёгкие пузырьки, при открытии рации кнопка «взлетает» и тает.
 */
export function RadioLauncher({ visible, opened, bottom, state, palette, forceDocked = false, hostSize, onOpen }: {
  visible: boolean;
  opened: boolean;
  /** Отступ кнопки от нижнего края экрана до первой перестановки. */
  bottom: number;
  state: RadioState;
  palette: LauncherPalette;
  forceDocked?: boolean;
  /** Измеренный размер слоя рации (надёжнее размеров окна на Android edge-to-edge). */
  hostSize?: { width: number; height: number } | null;
  onOpen: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const windowSize = useWindowDimensions();
  const { width, height } = hostSize && hostSize.width > 0 && hostSize.height > 0 ? hostSize : windowSize;
  const reduceMotion = useReducedMotion();
  const [saved, setSaved] = React.useState<DockPosition | null>(savedPosition);
  const [preview, setPreview] = React.useState<LauncherPosition | null>(null);
  const [pressed, setPressed] = React.useState(false);
  const [docked, setDockedState] = React.useState(() => launcherDocked || forceDocked);
  const setDocked = React.useCallback((next: boolean) => {
    launcherDocked = next;
    setDockedState(next);
  }, []);
  const drag = React.useRef<{ left: number; top: number } | null>(null);
  const tiltReset = React.useRef<ReturnType<typeof setTimeout>>();

  React.useEffect(() => {
    let cancelled = false;
    void loadLauncherPosition().then((position) => { if (!cancelled) setSaved(position); });
    return () => { cancelled = true; };
  }, []);
  React.useEffect(() => { if (forceDocked) setDocked(true); }, [forceDocked, setDocked]);

  const minTop = insets.top + EDGE;
  const travelY = Math.max(1, height - insets.bottom - EDGE - SIZE - minTop);
  const travelX = Math.max(1, width - SIZE);
  const rightSide = saved?.x !== 0;
  const tucked = !preview && docked;
  const position = preview ?? saved;
  const targetLeft = preview ? preview.x * travelX
    : saved ? (saved.x === 0 ? EDGE + insets.left : width - EDGE - SIZE - insets.right)
      : width - EDGE - SIZE - insets.right;
  const targetTop = position ? minTop + position.y * travelY : height - bottom - SIZE;
  const dockOffset = tucked ? DOCK_TRAVEL * (rightSide ? 1 : -1) : 0;
  const inward = (position?.x ?? 1) < 0.5 ? 1 : -1;
  const speaking = state === 'speakingSelf' || state === 'speakingOther';

  const left = useSharedValue(targetLeft);
  const top = useSharedValue(targetTop);
  const tuck = useSharedValue(dockOffset);
  const tuckIcon = useSharedValue(tucked ? 1 : 0);
  const lift = useSharedValue(preview ? 1 : 0);
  const press = useSharedValue(1);
  const land = useSharedValue(1);
  const tilt = useSharedValue(0);
  const carried = useSharedValue(0);
  const iconY = useSharedValue(0);
  const iconScaleX = useSharedValue(1);
  const iconScaleY = useSharedValue(1);
  const iconRotate = useSharedValue(0);
  const exit = useSharedValue(0);

  const shown = React.useRef(false);
  React.useEffect(() => {
    const appearing = visible && !shown.current;
    shown.current = visible;
    if (preview || reduceMotion || appearing || !visible) {
      left.value = targetLeft;
      top.value = targetTop;
      return;
    }
    left.value = withTiming(targetLeft, { duration: 300, easing: MOVE });
    top.value = withTiming(targetTop, { duration: 300, easing: MOVE });
  }, [left, top, preview, reduceMotion, targetLeft, targetTop, visible]);

  React.useEffect(() => {
    const timing = { duration: reduceMotion ? 0 : 300, easing: MOVE };
    tuck.value = withTiming(dockOffset, timing);
    tuckIcon.value = withTiming(tucked ? 1 : 0, timing);
  }, [dockOffset, reduceMotion, tuck, tuckIcon, tucked]);

  React.useEffect(() => {
    lift.value = withTiming(preview ? 1 : 0, { duration: reduceMotion ? 0 : 200 });
  }, [lift, preview, reduceMotion]);

  // The launcher lifts off and fades while the radio sheet opens.
  React.useEffect(() => {
    cancelAnimation(exit);
    if (!opened) { exit.value = 0; return; }
    exit.value = reduceMotion ? 1 : withTiming(1, { duration: 370, easing: Easing.bezier(0.22, 0.74, 0.35, 1) });
  }, [exit, opened, reduceMotion]);

  React.useEffect(() => {
    if (!visible || opened) {
      drag.current = null;
      setPreview(null);
      setPressed(false);
      carried.value = 0;
      tilt.value = 0;
    }
  }, [carried, opened, tilt, visible]);

  React.useEffect(() => () => clearTimeout(tiltReset.current), []);

  React.useEffect(() => {
    if (!visible || opened || pressed || docked) return;
    const timer = setTimeout(() => {
      launcherDocked = true;
      setDockedState(true);
    }, IDLE_DOCK_MS);
    return () => clearTimeout(timer);
  }, [visible, opened, pressed, docked]);

  // The icon leans while the button is carried and lands with a squash when dropped.
  const playLanding = () => {
    carried.value = 0;
    tilt.value = 0;
    if (reduceMotion) return;
    const ease = { easing: Easing.out(Easing.ease) };
    const step = (value: number, duration: number) => withTiming(value, { duration, ...ease });
    iconY.value = -5;
    iconScaleX.value = 1.18;
    iconScaleY.value = 1.18;
    iconRotate.value = 0;
    iconY.value = withDelay(140, withSequence(step(2, 174), step(-4, 145), step(0, 133), step(0, 128)));
    iconScaleX.value = withDelay(140, withSequence(step(1.24, 174), step(0.92, 145), step(1.05, 133), step(1, 128)));
    iconScaleY.value = withDelay(140, withSequence(step(0.78, 174), step(1.1, 145), step(0.96, 133), step(1, 128)));
    iconRotate.value = withDelay(140, withSequence(step(0, 174), step(-7, 145), step(3, 133), step(0, 128)));
    land.value = 1.1;
    land.value = withDelay(140, withSequence(step(0.9, 168), step(1.04, 168), step(1, 144)));
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(visible && !opened)
    .minDistance(6)
    .onStart(() => {
      drag.current = { left: left.value, top: top.value };
      setPressed(true);
    })
    .onUpdate((event) => {
      const current = drag.current;
      if (!current) return;
      if (!reduceMotion) {
        // Lean the icon toward the movement, like something carried on a string.
        const velocity = event.velocityX / 1000;
        carried.value = 1;
        tilt.value = withTiming(Math.max(-28, Math.min(28, velocity * 16)), { duration: 160, easing: Easing.bezier(0.3, 1.5, 0.5, 1) });
        clearTimeout(tiltReset.current);
        tiltReset.current = setTimeout(() => {
          if (drag.current) tilt.value = withTiming(0, { duration: 160, easing: Easing.bezier(0.3, 1.5, 0.5, 1) });
        }, 90);
      }
      const next = {
        x: Math.min(1, Math.max(0, (current.left + event.translationX) / travelX)),
        y: Math.min(1, Math.max(0, (current.top + event.translationY - minTop) / travelY)),
      };
      left.value = next.x * travelX;
      top.value = minTop + next.y * travelY;
      setPreview(next);
    })
    .onEnd((event, success) => {
      const current = drag.current;
      if (!current || !success) return;
      const dropped = { x: left.value / travelX, y: (top.value - minTop) / travelY };
      const next = nearestDock({ x: Math.min(1, Math.max(0, dropped.x)), y: Math.min(1, Math.max(0, dropped.y)) });
      const edgeGap = next.x === 0 ? left.value : travelX - left.value;
      const towardEdge = next.x === 0 ? -event.velocityX : event.velocityX;
      savedPosition = next;
      setSaved(next);
      setDocked(edgeGap <= DOCK_DROP_GAP || towardEdge >= DOCK_FLING_VELOCITY);
      void AsyncStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
    })
    .onFinalize(() => {
      const wasDragging = !!drag.current;
      drag.current = null;
      clearTimeout(tiltReset.current);
      setPressed(false);
      setPreview(null);
      if (wasDragging) playLanding();
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(visible && !opened)
    .onBegin(() => { press.value = withTiming(0.9, { duration: reduceMotion ? 0 : 200 }); })
    .onFinalize(() => { press.value = withTiming(1, { duration: reduceMotion ? 0 : 200 }); })
    .onEnd((_event, success) => {
      if (!success) return;
      if (tucked) setDocked(false);
      onOpen();
    });

  const wrapperStyle = useAnimatedStyle(() => ({
    left: left.value,
    top: top.value,
    transform: [{ translateX: tuck.value }],
  }));
  const buttonStyle = useAnimatedStyle(() => ({
    opacity: interpolate(exit.value, [0, 0.36, 0.65, 1], [1, 1, 0.65, 0]),
    shadowOpacity: 0.26 + lift.value * 0.08,
    shadowRadius: 10 + lift.value * 6,
    transform: [
      { translateY: interpolate(exit.value, [0, 0.36, 0.65, 1], [0, -13, -20, -28]) },
      { rotate: `${interpolate(exit.value, [0, 0.36, 0.65, 1], [0, -14, 9, 0])}deg` },
      { scale: (exit.value > 0 ? interpolate(exit.value, [0, 0.36, 0.65, 1], [0.9, 1.12, 0.9, 0.65]) : 1)
        * (1 + lift.value * 0.1) * press.value * land.value },
    ],
  }));
  const tuckIconStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tuckIcon.value * DOCK_ICON_INSET * (rightSide ? -1 : 1) },
      { scale: 1 - tuckIcon.value * 0.25 },
    ],
  }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: iconY.value },
      { rotate: `${tilt.value + iconRotate.value}deg` },
      { scale: 1 + carried.value * 0.18 },
      { scaleX: iconScaleX.value },
      { scaleY: iconScaleY.value },
    ],
  }));

  if (!visible) return null;
  const gesture = Gesture.Race(pan, tap);

  return (
    <Animated.View pointerEvents={opened ? 'none' : 'box-none'} style={[styles.wrapper, wrapperStyle]}
      accessibilityElementsHidden={opened} importantForAccessibility={opened ? 'no-hide-descendants' : 'auto'}>
      {!opened && speaking && !reduceMotion ? LAUNCHER_BUBBLES.map((bubble, index) => (
        <LauncherBubble key={index} {...bubble} inward={inward} color={palette.bubble} />
      )) : null}
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={t('Рация')}
          accessibilityState={{ disabled: opened }}
          onAccessibilityTap={() => { if (tucked) setDocked(false); onOpen(); }}
          style={[styles.button, { backgroundColor: palette.circle, shadowColor: palette.shadow }, buttonStyle]}
        >
          <Animated.View style={tuckIconStyle}>
            <Animated.Image source={RADIO_ICON} style={[styles.icon, iconStyle]} resizeMode="contain" />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** Light, airy bubbles: small, translucent, drifting up with a slight sway. */
function LauncherBubble({ angle, distance, size, delay, inward, color }: {
  angle: number; distance: number; size: number; delay: number; inward: 1 | -1; color: string;
}) {
  const progress = useSharedValue(0);
  const radians = (angle * Math.PI) / 180;
  const x = Math.cos(radians) * distance * inward;
  const y = Math.sin(radians) * distance;
  React.useEffect(() => {
    progress.value = 0;
    progress.value = withDelay(delay, withRepeat(withTiming(1, { duration: 2600, easing: Easing.bezier(0.33, 0.1, 0.45, 1) }), -1, false));
    return () => cancelAnimation(progress);
  }, [delay, progress]);
  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.2, 0.75, 1], [0, 0.7, 0.45, 0]),
    transform: [
      { translateX: interpolate(progress.value, [0, 0.5, 0.75, 1], [0, x * 0.45 + 3, x * 0.75 - 2, x]) },
      { translateY: interpolate(progress.value, [0, 0.5, 0.75, 1], [0, y * 0.5 - 6, y * 0.8 - 12, y - 18]) },
      { scale: interpolate(progress.value, [0, 0.5, 0.75, 1], [0.4, 0.95, 1.05, 1.15]) },
    ],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.bubble, {
      width: size, height: size, borderRadius: size / 2, marginLeft: -size / 2, marginTop: -size / 2, borderColor: color,
    }, animated]} />
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'absolute', width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center', zIndex: 70 },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 8 },
    elevation: 7,
  },
  icon: { width: 25, height: 25 },
  bubble: { position: 'absolute', left: '50%', top: '50%', borderWidth: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.4)' },
});
