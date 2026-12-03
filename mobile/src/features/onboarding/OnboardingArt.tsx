import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type EntryExitAnimationFunction,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Text } from '@/components/typography';
import type { OnboardingStepContent } from './steps';

/** Colours sampled from the reference screens. */
export const ONBOARDING_COLORS = {
  blue: '#0067FF',
  ink: '#0B1136',
  muted: '#8A8EA1',
  later: '#848B99',
  button: '#E9EDF0',
  buttonPressed: '#DCE1E6',
  track: '#ECEEF2',
  dot: '#C7CCD6',
  frame: '#E8ECF1',
  screen: '#F8FAFB',
  placeholder: '#E9EDF2',
  switchOff: '#DCE0E8',
  switchOffBorder: '#D2D7E0',
} as const;

/** The reference curve: quick start, long soft finish. */
export const ONBOARDING_EASING = Easing.bezier(0.22, 1, 0.36, 1);

// ── Step indicator ────────────────────────────────────────────────────────────
// A light track with three positions: the current step is a long blue capsule that slides along it.
const TRACK_W = 114;
const TRACK_H = 28;
const PAD = 13;
const DOT = 10;
const CAPSULE_W = 32;
const CAPSULE_H = 14;
const GAP = (TRACK_W - PAD * 2 - CAPSULE_W - DOT * 2) / 2;

export function StepIndicator({ step, count, scale, reduceMotion, label }: {
  step: number; count: number; scale: number; reduceMotion: boolean; label: string;
}) {
  const progress = useSharedValue(step);
  React.useEffect(() => {
    progress.value = withTiming(step, { duration: reduceMotion ? 0 : 280, easing: ONBOARDING_EASING });
  }, [progress, reduceMotion, step]);
  const capsule = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.value, [0, count - 1], [0, (count - 1) * (DOT + GAP) * scale]) }],
  }));
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 1, max: count, now: step + 1 }}
      style={[styles.track, { width: TRACK_W * scale, height: TRACK_H * scale, borderRadius: TRACK_H * scale / 2, marginTop: 3 * scale,
        paddingHorizontal: PAD * scale, columnGap: GAP * scale }]}>
      {Array.from({ length: count }, (_, index) => <IndicatorSlot key={index} index={index} progress={progress} scale={scale} />)}
      <Animated.View style={[styles.capsule, { left: PAD * scale, top: (TRACK_H - CAPSULE_H) * scale / 2,
        width: CAPSULE_W * scale, height: CAPSULE_H * scale, borderRadius: CAPSULE_H * scale / 2 }, capsule]} />
    </View>
  );
}

// Grey positions: the one under the capsule stretches to the capsule's width, so the others keep their places.
function IndicatorSlot({ index, progress, scale }: { index: number; progress: { value: number }; scale: number }) {
  const style = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [index - 1, index, index + 1], [DOT, CAPSULE_W, DOT], Extrapolation.CLAMP) * scale,
  }));
  return <Animated.View style={[styles.dot, { height: DOT * scale, borderRadius: DOT * scale / 2 }, style]} />;
}

// ── Background panel ──────────────────────────────────────────────────────────
/** A light settings screen behind the card: two quiet rows, fading into the white page below. */
export function SettingsPanel({ width, height, cardTop, scale }: { width: number; height: number; cardTop: number; scale: number }) {
  const frame = 15 * scale;
  const inner = width - frame * 2;
  const row = (top: number) => <>
    <Rect x={frame + 17 * scale} y={top} width={33 * scale} height={33 * scale} rx={8 * scale} fill={ONBOARDING_COLORS.placeholder} />
    <Rect x={frame + 66 * scale} y={top + 10 * scale} width={Math.max(0, inner - 110 * scale)} height={13 * scale} rx={6.5 * scale}
      fill={ONBOARDING_COLORS.placeholder} />
  </>;
  const fadeFrom = Math.min(height - 1, cardTop + 110 * scale);
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="onboarding-fade" x1="0" y1={fadeFrom} x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height + 40 * scale} rx={32 * scale} fill={ONBOARDING_COLORS.frame} />
      <Rect x={frame} y={frame} width={inner} height={height + 40 * scale} rx={22 * scale} fill={ONBOARDING_COLORS.screen} />
      {row(cardTop - 50 * scale)}
      {row(cardTop + 99 * scale)}
      <Rect x={0} y={fadeFrom} width={width} height={height - fadeFrom} fill="url(#onboarding-fade)" />
    </Svg>
  );
}

// ── Raised setting card ───────────────────────────────────────────────────────
const CARD_H = 80;
// Soft shadow, fitted to the reference: blur 14, 12 down, 30% of a slate blue. Drawn from three slices
// (two corners and a 1 px middle stretched to the card's width) so it stays sharp at any width.
const SHADOW = {
  left: require('../../../assets/onboarding/card-shadow-left.png'),
  middle: require('../../../assets/onboarding/card-shadow-middle.png'),
  right: require('../../../assets/onboarding/card-shadow-right.png'),
  margin: 44, top: 32, height: 172, cap: 108,
};

export const cardEntering = (reduceMotion: boolean): EntryExitAnimationFunction | undefined => reduceMotion ? undefined : () => {
  'worklet';
  const timing = { duration: 260, easing: ONBOARDING_EASING };
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 10 }, { scale: 0.97 }] },
    animations: { opacity: withTiming(1, timing), transform: [{ translateY: withTiming(0, timing) }, { scale: withTiming(1, timing) }] },
  };
};

export const fadeExiting = (reduceMotion: boolean): EntryExitAnimationFunction | undefined => reduceMotion ? undefined : () => {
  'worklet';
  return { initialValues: { opacity: 1 }, animations: { opacity: withTiming(0, { duration: 130 }) } };
};

export function SettingCard({ content, width, scale, reduceMotion, label }: {
  content: OnboardingStepContent; width: number; scale: number; reduceMotion: boolean; label: string;
}) {
  const s = (value: number) => value * scale;
  const middle = Math.max(0, width + s(SHADOW.margin) * 2 - s(SHADOW.cap) * 2);
  return (
    <View style={{ width, height: s(CARD_H) }}>
      <View pointerEvents="none" style={[styles.shadow, { left: -s(SHADOW.margin), top: -s(SHADOW.top), height: s(SHADOW.height) }]}>
        <Image source={SHADOW.left} style={{ width: s(SHADOW.cap), height: s(SHADOW.height) }} />
        <Image source={SHADOW.middle} resizeMode="stretch" style={{ width: middle, height: s(SHADOW.height) }} />
        <Image source={SHADOW.right} style={{ width: s(SHADOW.cap), height: s(SHADOW.height) }} />
      </View>
      <View style={[styles.card, { borderRadius: s(22), paddingLeft: s(25), paddingRight: s(22) }]}>
        <View style={[styles.tile, { width: s(44), height: s(44), borderRadius: s(11) }]}>
          <SettingIcon name={content.icon} size={s(ICON_SIZE[content.icon])} />
        </View>
        <Text style={[styles.cardLabel, { marginLeft: s(17), marginRight: s(10), marginBottom: s(4), fontSize: s(17.4), lineHeight: s(22) }]}
          numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15}>
          {label}
        </Text>
        <DemoSwitch on={content.switchOn} scale={scale} reduceMotion={reduceMotion} />
      </View>
    </View>
  );
}

/** Shows the state the step asks for: it starts in the other state and flips once the card is up. */
function DemoSwitch({ on, scale, reduceMotion }: { on: boolean; scale: number; reduceMotion: boolean }) {
  const W = 54 * scale;
  const H = 30 * scale;
  const knob = 24 * scale;
  const inset = (H - knob) / 2;
  const value = useSharedValue(reduceMotion ? (on ? 1 : 0) : on ? 0 : 1);
  React.useEffect(() => {
    value.value = reduceMotion ? (on ? 1 : 0) : withDelay(200, withTiming(on ? 1 : 0, { duration: 220, easing: ONBOARDING_EASING }));
  }, [on, reduceMotion, value]);
  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(value.value, [0, 1], [ONBOARDING_COLORS.switchOff, ONBOARDING_COLORS.blue]),
    borderColor: interpolateColor(value.value, [0, 1], [ONBOARDING_COLORS.switchOffBorder, ONBOARDING_COLORS.blue]),
  }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: value.value * (W - knob - inset * 2) }] }));
  return (
    <Animated.View style={[styles.switch, { width: W, height: H, borderRadius: H / 2, padding: inset - 1, marginLeft: 12 * scale }, track]}>
      <Animated.View style={[styles.knob, { width: knob, height: knob, borderRadius: knob / 2 }, thumb]} />
    </Animated.View>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────
// White glyphs drawn after the reference: a solid bell with its clapper, a microphone on a stand,
// and a battery outline with an inner frame.
/** Glyph boxes (24-unit artwork) sized to the reference: bell 23×30, microphone 20×29, battery 27×17. */
const ICON_SIZE: Record<OnboardingStepContent['icon'], number> = { bell: 32.5, microphone: 33.5, battery: 29.5 };

function SettingIcon({ name, size }: { name: OnboardingStepContent['icon']; size: number }) {
  const white = '#FFFFFF';
  if (name === 'bell') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Circle cx={12} cy={2.9} r={1.55} fill={white} />
        <Path fill={white} d="M12 3.9c-3.55 0-6.1 2.75-6.1 6.55v3.95c0 .95-.42 1.85-1.15 2.45l-1.1.9c-.55.45-.23 1.35.48 1.35h15.74c.71 0 1.03-.9.48-1.35l-1.1-.9a3.17 3.17 0 0 1-1.15-2.45v-3.95c0-3.8-2.55-6.55-6.1-6.55Z" />
        <Path fill={white} d="M9.35 20.15h5.3a2.65 2.65 0 0 1-5.3 0Z" />
      </Svg>
    );
  }
  if (name === 'microphone') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Rect x={8.6} y={1.6} width={6.8} height={12.6} rx={3.4} fill={white} />
        <Path d="M5.6 10.9a6.4 6.4 0 0 0 12.8 0M12 17.3v3.7M8.6 21.3h6.8" stroke={white} strokeWidth={1.9} strokeLinecap="round" fill="none" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={1.9} y={6.1} width={18} height={11.8} rx={2.3} stroke={white} strokeWidth={1.8} fill="none" />
      <Rect x={4.6} y={8.8} width={12.6} height={6.4} rx={0.9} stroke={white} strokeWidth={1.3} fill="none" />
      <Rect x={20.6} y={9.9} width={1.9} height={4.2} rx={0.95} fill={white} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center', backgroundColor: ONBOARDING_COLORS.track },
  dot: { backgroundColor: ONBOARDING_COLORS.dot },
  capsule: { position: 'absolute', backgroundColor: ONBOARDING_COLORS.blue },
  shadow: { position: 'absolute', flexDirection: 'row' },
  card: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF' },
  tile: { alignItems: 'center', justifyContent: 'center', backgroundColor: ONBOARDING_COLORS.blue },
  cardLabel: { flex: 1, minWidth: 0, color: ONBOARDING_COLORS.ink, fontWeight: '500' },
  switch: { borderWidth: 1, justifyContent: 'center' },
  knob: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A', shadowOpacity: 0.18, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
});
