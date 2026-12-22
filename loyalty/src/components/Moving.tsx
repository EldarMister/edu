import { useState, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { T } from './Text';

const TIME = { duration: 240, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };
/** How far a digit travels. */
const TRAVEL = 24;
/** Wide enough for any words that change in place. */
const ROOM = 340;

interface Change {
  now: string;
  /** What is leaving; null — there was nothing yet. */
  was: string | null;
  /** How wide the leaving text is. */
  width: number;
  turn: number;
}

/** Remembers the text being replaced. Each change is drawn by a new component (`turn` is its key), so it always starts anew. */
function useChange(text: string) {
  const [change, setChange] = useState<Change>({ now: text, was: null, width: 0, turn: 0 });
  const [measured] = useState({ width: 0 });
  if (change.now !== text) setChange({ now: text, was: change.now, width: measured.width, turn: change.turn + 1 });
  return { change, onWidth: (width: number) => { measured.width = width; } };
}

/** 0 → 1, from the moment the new text is measured: until then the old one stands still. */
function useTurn({ was, width }: Change, onWidth: (width: number) => void) {
  const progress = useSharedValue(was === null ? 1 : 0);
  const started = useSharedValue(was === null);
  const next = useSharedValue(width);
  const measure = (value: number) => {
    // A hidden tab measures zero.
    if (!value) return;
    onWidth(value);
    next.value = value;
    if (started.value) return;
    started.value = true;
    progress.value = withTiming(1, TIME);
  };
  return { progress, started, next, measure };
}

/** The big sum. Only what changes moves: old digits leave upwards, new ones come from below. */
export function Amount({ text }: { text: string }) {
  const { change, onWidth } = useChange(text);
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={text} style={styles.amount}>
      <Digits key={change.turn} change={change} onWidth={onWidth} />
    </View>
  );
}

/** Digits one by one, everything between them in one piece. */
const partsOf = (text: string | null) => text?.match(/\d|\D+/g) ?? [];

function Digits({ change, onWidth }: { change: Change; onWidth: (width: number) => void }) {
  const { progress, started, next, measure } = useTurn(change, onWidth);
  const coming = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * TRAVEL }] }));
  const leaving = useAnimatedStyle(() => ({ opacity: 1 - progress.value, transform: [{ translateY: -progress.value * TRAVEL }] }));
  // Both texts end alike, so what stays only follows the end of the line.
  const staying = useAnimatedStyle(() => ({
    opacity: started.value ? 1 : 0,
    transform: [{ translateX: change.was === null ? 0 : ((change.width - next.value) / 2) * (1 - progress.value) }],
  }));
  const stayed = useAnimatedStyle(() => ({ opacity: started.value ? 0 : 1 }));

  const now = partsOf(change.now);
  const was = partsOf(change.was);
  const row = (parts: string[], others: string[], moving: typeof coming, still: typeof stayed, size: object | null) => parts.map((part, i) => (
    <Animated.View key={i} style={part === others[others.length - parts.length + i] ? still : moving}>
      <T variant="amount" style={[styles.digit, size]} maxFontSizeMultiplier={1.1}>{part}</T>
    </Animated.View>
  ));
  const sizeOf = (text: string | null) => (text && text.length > 13 ? styles.long : null);
  return (
    <>
      <View style={styles.digits} aria-hidden onLayout={(e) => measure(e.nativeEvent.layout.width)}>
        {row(now, was, coming, staying, sizeOf(change.now))}
      </View>
      {was.length ? (
        <View style={styles.over} aria-hidden>
          <View style={styles.digits}>{row(was, now, leaving, stayed, sizeOf(change.was))}</View>
        </View>
      ) : null}
    </>
  );
}

type WordsProps = Omit<ComponentProps<typeof T>, 'children'> & { height?: number };

/** Words that change in place: the old ones fade into the new ones while the room for them grows or shrinks. */
export function Words({ children, ...props }: WordsProps & { children: string }) {
  const { change, onWidth } = useChange(children);
  return <Swap key={change.turn} change={change} onWidth={onWidth} {...props} />;
}

function Swap({ change, onWidth, height = 22, ...props }: WordsProps & { change: Change; onWidth: (width: number) => void }) {
  const { progress, next, measure } = useTurn(change, onWidth);
  const room = useAnimatedStyle(() => ({
    width: change.was === null ? next.value : change.width + (next.value - change.width) * progress.value,
  }));
  const coming = useAnimatedStyle(() => ({ opacity: progress.value }));
  const leaving = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  return (
    <Animated.View style={[{ height }, room]}>
      <Animated.View style={[styles.words, coming]}>
        <T {...props} numberOfLines={1} onLayout={(e) => measure(Math.ceil(e.nativeEvent.layout.width))}>{change.now || '\u00A0'}</T>
      </Animated.View>
      {change.was ? (
        <Animated.View style={[styles.words, leaving]} aria-hidden><T {...props} numberOfLines={1}>{change.was}</T></Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The digits that have left lie, unseen, over whatever is above the sum: they must not catch its touches.
  amount: { alignItems: 'center', alignSelf: 'stretch', pointerEvents: 'none' },
  digits: { flexDirection: 'row' },
  digit: { fontVariant: ['tabular-nums'] },
  long: { fontSize: 36 },
  over: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  words: {
    position: 'absolute', top: 0, bottom: 0, left: '50%', width: ROOM, marginLeft: -ROOM / 2, alignItems: 'center', justifyContent: 'center',
    pointerEvents: 'none',
  },
});
