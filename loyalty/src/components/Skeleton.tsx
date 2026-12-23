import { useEffect, useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing, FadeIn, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { makeStyles, useColors, useStrings } from '@/settings';

/** What loads faster than this shows no grey shapes at all: a flash of them is worse than nothing. */
const PATIENCE = 220;
const SWEEP_MS = 1250;

/** Stands where something is still loading, in its shape, so that nothing jumps when it comes. A gleam runs over it. */
export function Skeleton({ on = 'card', style, children }: {
  /** What it lies on: the gleam is of that colour, so it shows on the grey shapes alone. */
  on?: 'card' | 'page';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const colors = useColors();
  const t = useStrings();
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  return (
    <Animated.View
      entering={FadeIn.delay(PATIENCE).duration(200).reduceMotion(ReduceMotion.System)}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t.loading}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={[styles.clip, style]}
    >
      {children}
      {width && !still ? <Gleam key={width} width={width} color={colors[on]} /> : null}
    </Animated.View>
  );
}

/** One strip for the whole group: the shapes themselves stand still, so it costs the phone next to nothing. */
function Gleam({ width, color }: { width: number; color: string }) {
  const id = `gleam${useId().replace(/\W/g, '')}`;
  const strip = Math.max(width * 0.55, 120);
  const x = useSharedValue(-strip);
  useEffect(() => {
    x.value = withRepeat(withDelay(260, withTiming(width, { duration: SWEEP_MS, easing: Easing.inOut(Easing.sin) })), -1);
  }, [width, x]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View style={[styles.gleam, { width: strip }, moved]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" x2="1" y1="0" y2="0">
            <Stop offset={0} stopColor={color} stopOpacity={0} />
            <Stop offset={0.5} stopColor={color} stopOpacity={0.75} />
            <Stop offset={1} stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/** A grey shape. A line of text is 0.7 of its line height, with the rest as air around it. */
function Bone({ width, height, radius = height / 2, style }: { width: DimensionValue; height: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { drop } = useColors();
  return <View style={[{ width, height, borderRadius: radius, backgroundColor: drop }, style]} />;
}

const NAMES = ['52%', '38%', '46%'] as const;

/** Rows of restaurants, purchases or cashback. `lines` — grey lines under the name; `right` — what stands at the end. */
export function RowBones({ count = 3, lines = 1, right = 'sum' }: { count?: number; lines?: number; right?: 'sum' | 'pill' }) {
  const styles = useStyles();
  return (
    <Skeleton>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.row}>
          <Bone width={42} height={42} radius={12} />
          <View style={styles.text}>
            <Bone width={NAMES[i % 3]!} height={13} style={styles.name} />
            {Array.from({ length: lines }, (_line, n) => <Bone key={n} width={n ? '34%' : '64%'} height={10} style={styles.small} />)}
          </View>
          {right === 'pill' ? <Bone width={92} height={36} radius={18} /> : <Bone width={62} height={13} />}
          {i ? <View style={styles.line} /> : null}
        </View>
      ))}
    </Skeleton>
  );
}

/** Rows with words on both sides: a profile or the lines of a check. */
export function FactBones({ count }: { count: number }) {
  const styles = useStyles();
  return (
    <Skeleton>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.fact}>
          <Bone width={NAMES[i % 3]!} height={13} />
          <Bone width={64} height={13} />
          {i ? <View style={[styles.line, styles.wide]} /> : null}
        </View>
      ))}
    </Skeleton>
  );
}

/** Dishes of a menu, two in a row. `side` — of a photo. */
export function DishBones({ side }: { side: number }) {
  const styles = useStyles();
  return (
    <Skeleton on="page" style={styles.dishes}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ width: side }}>
          <Bone width={side} height={side} radius={22} />
          <Bone width={64} height={13} style={styles.price} />
          <Bone width={NAMES[i % 3]!} height={11} style={styles.name} />
        </View>
      ))}
    </Skeleton>
  );
}

/** The head of a restaurant's page. */
export function PlaceBones() {
  const styles = useStyles();
  return (
    <Skeleton on="page">
      <Bone width={64} height={64} />
      <Bone width="58%" height={26} style={styles.change} />
      <Bone width="74%" height={13} style={styles.price} />
    </Skeleton>
  );
}

/** The card with the QR code on the home screen. */
export function CardBones() {
  const styles = useStyles();
  return (
    <Skeleton style={styles.card}>
      <Bone width={116} height={116} radius={16} />
      <View style={styles.cardText}>
        <View>
          <Bone width={88} height={13} style={styles.name} />
          <Bone width={150} height={10} style={styles.small} />
        </View>
        <Bone width={118} height={36} radius={18} />
      </View>
    </Skeleton>
  );
}

/** The large sum in the middle of a screen; `under` — with a line below it. */
export function SumBones({ under }: { under?: boolean }) {
  const styles = useStyles();
  return (
    <Skeleton on="page" style={styles.sum}>
      <Bone width={176} height={34} radius={12} style={styles.amount} />
      {under ? <Bone width={120} height={10} style={styles.small} /> : null}
    </Skeleton>
  );
}

/** The code of the card on the whole screen, with its number. */
export function CodeBones({ size }: { size: number }) {
  const styles = useStyles();
  return (
    <Skeleton on="page" style={styles.code}>
      <Bone width={size} height={size} radius={28} />
      <Bone width={168} height={22} radius={8} style={styles.number} />
    </Skeleton>
  );
}

/** Round, with a button under it: the guest in the profile. */
export function FaceBones() {
  const styles = useStyles();
  return (
    <Skeleton on="page" style={styles.face}>
      <Bone width={104} height={104} />
      <Bone width={96} height={34} style={styles.change} />
    </Skeleton>
  );
}

/** Streets without a town: it covers the map until the real ones have come. */
export function MapBones() {
  const { card, line } = useColors();
  return (
    <Skeleton style={[StyleSheet.absoluteFill, { backgroundColor: card }]}>
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <Path
          d="M-20 250L410 190M-20 470L410 440M-20 640L410 690M80 -20L120 864M250 -20L230 864M345 -20L380 864"
          stroke={line} strokeWidth={9} fill="none"
        />
        <Path
          d="M-20 90L410 60M-20 350L410 322M-20 560L410 566M-20 770L410 800M20 -20L40 864M180 -20L176 864M300 -20L306 864"
          stroke={line} strokeWidth={3.5} fill="none"
        />
      </Svg>
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  gleam: { position: 'absolute', top: 0, bottom: 0, left: 0, pointerEvents: 'none' },
});

// The sizes are those of what comes in their place: see `parts.tsx` and the screens.
const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  text: { flex: 1, gap: 1 },
  dishes: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 24, marginTop: 24 },
  price: { marginTop: 12 },
  name: { marginVertical: 4 },
  small: { marginVertical: 4 },
  line: { position: 'absolute', top: 0, left: 54, right: 0, height: 1, backgroundColor: colors.line },
  wide: { left: 4, right: 4 },
  fact: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  card: { flexDirection: 'row', gap: 14 },
  cardText: { flex: 1, justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  sum: { alignItems: 'center' },
  amount: { marginVertical: 10 },
  code: { alignItems: 'center' },
  number: { marginTop: 18, marginBottom: 6 },
  face: { alignItems: 'center' },
  change: { marginTop: 14 },
}));
