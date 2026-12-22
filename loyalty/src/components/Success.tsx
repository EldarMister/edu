import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming,
  type SharedValue, type WithTimingConfig,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { signed } from '@/lib/format';
import { makeStyles, useColors } from '@/settings';
import { T } from './Text';

const system = ReduceMotion.System;
const out = Easing.out(Easing.cubic);

/** Runs from 0 to 1 once, `delay` ms after the screen has opened. */
function useOnce(delay: number, duration: number, easing: WithTimingConfig['easing'] = out) {
  const value = useSharedValue(0);
  useEffect(() => {
    value.value = withDelay(delay, withTiming(1, { duration, easing, reduceMotion: system }), system);
    // The screen plays once.
  }, []);
  return value;
}

/** Radius of the disc. Everything around it is measured in these, from its middle. */
const R = 52;
const MIDDLE = { x: R * 1.9, y: R * 1.62 };
const BOX = { width: R * 3.86, height: R * 3.44 };
/** Half the thickness of a stripe. */
const HALF = R * 0.255;

/** Where the first round end of a stripe is, how far the second one goes from it, and when. */
const STRIPES = [
  { x: -1.594, y: -0.011, length: 2.41, from: 0, time: 190 },
  { x: -1.1, y: 0.772, length: 2.4, from: 160, time: 210 },
  { x: 1.516, y: -0.722, length: 0.19, from: 270, time: 120 },
  { x: -0.367, y: 1.42, length: 1.835, from: 330, time: 210 },
];
/** Where rings and crosses fly to; `r` — the radius of a ring. */
const SPECKS = [
  { x: -1.644, y: -0.509, r: 0.042 }, { x: 1.626, y: 0.391, r: 0.05 }, { x: 0.84, y: 1.58, r: 0.042 }, { x: -0.843, y: 1.66, r: 0.075 },
  { x: -0.42, y: -1.42, r: 0.05 }, { x: -1.36, y: 0.509, r: 0 }, { x: 1.25, y: 1.19, r: 0 }, { x: 1.0, y: -1.3, r: 0 },
];
const DISC = 300;
const INNER = 500;
const FLY = 570;
/** From the first stripe to the tick: the sound belongs there. */
export const TICK_AFTER = 700;
/** The tick lies in a window of this width and is uncovered from left to right, as a hand would draw it. */
const TICK = 60;

/** Stripes run out aslant, a disc grows over them, rings and crosses fly from under it, and a tick is drawn on it. */
export function Tick({ delay }: { delay: number }) {
  const { dark } = useColors();
  const ink = INKS[dark ? 'dark' : 'light'];
  const disc = useOnce(delay + DISC, 260);
  const inner = useOnce(delay + INNER, 230);
  const fly = useOnce(delay + FLY, 620);
  const drawn = useOnce(delay + TICK_AFTER, 340, Easing.bezier(0.45, 0, 0.2, 1));

  const grown = useAnimatedStyle(() => ({ transform: [{ scale: disc.value }] }));
  const filled = useAnimatedStyle(() => ({ opacity: inner.value > 0 ? 1 : 0, transform: [{ scale: 0.28 + inner.value * 0.72 }] }));
  const cover = useAnimatedStyle(() => ({ transform: [{ translateX: (drawn.value - 1) * TICK }] }));
  // Moves back as much as its window moves on, so the tick itself stands still.
  const still = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - drawn.value) * TICK }] }));
  return (
    <View style={styles.box} aria-hidden>
      {STRIPES.map((stripe) => <Stripe key={stripe.from} {...stripe} delay={delay} color={ink.stripe} />)}
      {SPECKS.map((speck, i) => <Speck key={i} {...speck} fly={fly} color={ink.rim} />)}
      <Animated.View style={[styles.disc, { backgroundColor: ink.rim }, grown]} />
      <Animated.View style={[styles.disc, styles.inner, { backgroundColor: ink.disc }, filled]} />
      <View style={styles.window}>
        <Animated.View style={[styles.fill, cover]}>
          <Animated.View style={still}>
            <Svg width={TICK} height={TICK} viewBox="-30 -30 60 60" fill="none">
              <Path d="M-21 3.6L-7.8 15.8L21.8 -15.4" stroke={ink.tick} strokeWidth={5.6} />
            </Svg>
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

/** Starts as a dot and grows into a stripe: a second one of the same shape slides into the first. */
function Stripe({ x, y, length, from, time, delay, color }: (typeof STRIPES)[number] & { delay: number; color: string }) {
  const long = length * R;
  const grown = useOnce(delay + from, time);
  const place = useAnimatedStyle(() => ({ transform: [{ rotate: '-30deg' }, { scale: Math.min(grown.value * 6, 1) }] }));
  const slid = useAnimatedStyle(() => ({ transform: [{ translateX: (grown.value - 1) * long }] }));
  return (
    <Animated.View style={[styles.stripe, { left: MIDDLE.x + x * R - HALF, top: MIDDLE.y + y * R - HALF, width: long + HALF * 2 }, place]}>
      <Animated.View style={[styles.stripeInk, { backgroundColor: color }, slid]} />
    </Animated.View>
  );
}

function Speck({ x, y, r, fly, color }: (typeof SPECKS)[number] & { fly: SharedValue<number>; color: string }) {
  const away = Math.hypot(x, y);
  // From the edge of the disc outwards.
  const [fromX, fromY] = [(x / away) * R * 0.85, (y / away) * R * 0.85];
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(fly.value * 4, 1) * (r ? 1 : 0.8),
    transform: [
      { translateX: fromX + (x * R - fromX) * fly.value },
      { translateY: fromY + (y * R - fromY) * fly.value },
      { rotate: `${(1 - fly.value) * 90}deg` },
    ],
  }));
  const size = r * R * 2;
  return (
    <Animated.View style={[styles.speck, style]}>
      {r ? <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: size > 6 ? 1.6 : 1.2, borderColor: color }} /> : (
        <Svg width={8} height={8} viewBox="0 0 8 8"><Path d="M1.2 2.4L6.8 5.6M5.6 1.2L2.4 6.8" stroke={color} strokeWidth={1} /></Svg>
      )}
    </Animated.View>
  );
}

const INKS = {
  light: { stripe: '#D2D2D2', rim: '#4A4A4A', disc: '#333333', tick: '#FFFFFF' },
  dark: { stripe: '#2B2B2E', rim: '#BDBDC3', disc: '#F4F4F5', tick: '#181818' },
};

const COUNT_MS = 750;

/** The cashback runs up from zero. A screen reader is told the sum at once. */
export function CountUp({ value, delay }: { value: number; delay: number }) {
  const still = useReducedMotion();
  const [part, setPart] = useState(still ? 1 : 0);
  useEffect(() => {
    if (still) return undefined;
    let frame = 0;
    const start = Date.now() + delay;
    const step = () => {
      const now = Math.min(Math.max((Date.now() - start) / COUNT_MS, 0), 1);
      setPart(1 - (1 - now) ** 3);
      if (now < 1) frame = requestAnimationFrame(step);
    };
    // Nothing is drawn while there is nothing to count.
    const timer = setTimeout(step, delay);
    return () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [delay, still]);
  return (
    <T variant="amount" accessibilityLabel={signed(value)} style={styles.count} numberOfLines={1} adjustsFontSizeToFit>
      {signed(Math.max(Math.round(value * part), 1))}
    </T>
  );
}

/** Comes up into its place. */
export function Rise({ delay, children }: { delay: number; children: ReactNode }) {
  const up = useOnce(delay, 380);
  const style = useAnimatedStyle(() => ({ opacity: up.value, transform: [{ translateY: (1 - up.value) * 14 }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** The paper is fed line by line: a jerk, then a stop while the line is printed. */
const LINE = 21;
const LINE_MS = 118;
const JERK = 0.5;
/** How far the paper falls when it is torn off, and the room for it to swing. */
const DROP = 12;
const SWING = 10;
const PRINTER = 18;

/**
 * A check printed before your eyes: the printer slides out, feeds the paper in jerks, the paper is torn off and the printer
 * goes away. The room for all of it is kept from the start, so nothing around moves.
 */
export function Printed({ delay, width, onDone, children }: { delay: number; width: number; onDone: () => void; children: ReactNode }) {
  const machine = usePrinter();
  const colors = useColors();
  const calm = useReducedMotion();
  const height = useSharedValue(0);
  const lines = useSharedValue(1);
  /** How many lines are out. */
  const fed = useSharedValue(0);
  const printer = useSharedValue(0);
  const torn = useSharedValue(0);
  const swing = useSharedValue(0);
  const started = useRef(false);

  const start = (tall: number) => {
    height.value = tall;
    if (started.current) return;
    started.current = true;
    const count = Math.max(Math.ceil(tall / LINE), 1);
    const time = calm ? 0 : count * LINE_MS;
    const wait = calm ? 0 : delay;
    lines.value = count;
    fed.value = withDelay(wait, withTiming(count, { duration: time, easing: Easing.linear }), ReduceMotion.Never);
    printer.value = calm ? 0 : withSequence(
      withDelay(delay - 260, withTiming(1, { duration: 240, easing: out })),
      withDelay(time + 330, withTiming(0, { duration: 260, easing: Easing.in(Easing.cubic) })),
    );
    torn.value = withDelay(wait + time + (calm ? 0 : 170), withSpring(1, { mass: 1, damping: 14, stiffness: 260, reduceMotion: system }), ReduceMotion.Never);
    swing.value = calm ? 0 : withDelay(delay + time + 170, withSequence(
      withTiming(-1.1, { duration: 110, easing: out }), withSpring(0, { mass: 1, damping: 9, stiffness: 190 }),
    ));
    setTimeout(onDone, wait + time + (calm ? 0 : 420));
  };

  const paper = useAnimatedStyle(() => {
    const whole = Math.floor(fed.value);
    const part = Math.min((fed.value - whole) / JERK, 1);
    const share = Math.min((whole + 1 - (1 - part) ** 2) / lines.value, 1);
    return {
      opacity: height.value ? 1 : 0,
      transform: [
        { translateY: (fed.value ? share - 1 : -1) * height.value - PRINTER / 2 + torn.value * (DROP + PRINTER / 2) },
        { rotate: `${swing.value}deg` },
      ],
    };
  });
  // It trembles while it prints.
  const body = useAnimatedStyle(() => ({
    opacity: printer.value,
    transform: [
      { translateY: (1 - printer.value) * -10 + (fed.value > 0 && fed.value < lines.value ? Math.sin(fed.value * Math.PI * 4) * 0.6 : 0) },
      { scaleX: 0.86 + printer.value * 0.14 },
    ],
  }));
  const shade = useAnimatedStyle(() => ({ opacity: printer.value * (1 - torn.value) }));
  return (
    <View style={{ width: width + SWING * 2 }}>
      <View style={machine.mouth}>
        <Animated.View style={paper} onLayout={(e) => start(e.nativeEvent.layout.height)}>{children}</Animated.View>
        <Animated.View style={[machine.shade, shade]}>
          <Svg width={width} height={16}>
            <Defs>
              <LinearGradient id="shade" x1="0" x2="0" y1="0" y2="1">
                <Stop offset={0} stopColor="#000000" stopOpacity={colors.dark ? 0.5 : 0.2} />
                <Stop offset={1} stopColor="#000000" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width={width} height={16} fill="url(#shade)" />
          </Svg>
        </Animated.View>
      </View>
      <Animated.View style={[machine.printer, body]}><View style={machine.slot} /></Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: BOX,
  stripe: { position: 'absolute', height: HALF * 2, borderRadius: HALF, overflow: 'hidden', transformOrigin: [HALF, HALF, 0] },
  stripeInk: { width: '100%', height: '100%', borderRadius: HALF },
  disc: { position: 'absolute', left: MIDDLE.x - R, top: MIDDLE.y - R, width: R * 2, height: R * 2, borderRadius: R },
  inner: { margin: R * 0.095, width: R * 1.81, height: R * 1.81 },
  speck: {
    position: 'absolute', left: MIDDLE.x - 6, top: MIDDLE.y - 6, width: 12, height: 12, alignItems: 'center', justifyContent: 'center',
  },
  window: { position: 'absolute', left: MIDDLE.x - TICK / 2, top: MIDDLE.y - TICK / 2, width: TICK, height: TICK, overflow: 'hidden' },
  fill: { width: TICK, height: TICK, overflow: 'hidden' },
  count: { fontVariant: ['tabular-nums'], textAlign: 'center' },
});

const usePrinter = makeStyles((colors) => ({
  // Under the slot: the paper comes from behind the printer.
  mouth: { overflow: 'hidden', marginTop: PRINTER / 2, paddingHorizontal: SWING, paddingBottom: DROP + 6 },
  shade: { position: 'absolute', top: 0, left: SWING },
  printer: {
    position: 'absolute', top: 0, left: 0, right: 0, height: PRINTER, borderRadius: PRINTER / 2, justifyContent: 'center',
    paddingHorizontal: SWING - 3, backgroundColor: colors.dark ? '#3A3A3E' : '#DCDCDF',
  },
  slot: { height: 4, borderRadius: 2, backgroundColor: colors.dark ? '#0B0B0C' : '#2B2B2D' },
}));
