import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { usePlace } from '@/api';
import { choosePlace } from '@/place';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Mark } from './icons';
import { Tile } from './parts';
import { T } from './Text';

const ITEM = 74;
const LOGO = 52;
/** Between the logo and the ring around it. */
const GAP = 3;
const RING = LOGO + (GAP + 2) * 2;
const SPRING = { mass: 1, damping: 22, stiffness: 260, reduceMotion: ReduceMotion.System };

/** The chosen restaurants in a row: one tap, and the sums and the history are of that one. */
export function Switcher() {
  const styles = useStyles();
  const t = useStrings();
  const { mine, place } = usePlace();
  const screen = useWindowDimensions().width;
  const list = useRef<ScrollViewInstance>(null);
  const index = place ? mine!.indexOf(place) + 1 : 0;
  const at = useSharedValue(index);
  useEffect(() => {
    at.value = withSpring(index, SPRING);
    // The neighbours stay in sight, so it is clear that there is more.
    list.current?.scrollTo({ x: Math.max(index * ITEM + ITEM / 2 + layout.margin - screen / 2, 0) });
  }, [at, index, screen]);
  const ring = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * ITEM }] }));

  if (!mine || mine.length < 2) return null;
  return (
    <ScrollView
      ref={list}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={t.myRestaurants}
      style={styles.row}
      contentContainerStyle={styles.items}
    >
      <Animated.View style={[styles.ring, ring]} aria-hidden />
      <Item label={t.all} on={!place} onPress={() => choosePlace(null)}>
        <View style={styles.all}><Mark size={26} /></View>
      </Item>
      {mine.map((r) => (
        <Item key={r.id} label={r.name} on={r === place} onPress={() => choosePlace(r.id)}>
          <Tile name={r.name} logo={r.logo} round={LOGO} />
        </Item>
      ))}
    </ScrollView>
  );
}

function Item({ label, on, onPress, children }: { label: string; on: boolean; onPress: () => void; children: ReactNode }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}
    >
      <View style={styles.logo}>{children}</View>
      <T variant="tab" soft={!on} numberOfLines={2} style={styles.name} maxFontSizeMultiplier={1.1}>{label}</T>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  // To both edges of the screen, and to the shadowless top: the page around it has margins.
  row: { marginHorizontal: -layout.margin, marginTop: -8, marginBottom: 18, flexGrow: 0 },
  items: { paddingHorizontal: layout.margin - (ITEM - RING) / 2 },
  ring: {
    position: 'absolute', top: 0, left: layout.margin, width: RING, height: RING, borderRadius: RING / 2,
    borderWidth: 2, borderColor: colors.text,
  },
  item: { width: ITEM, alignItems: 'center', gap: 5 },
  logo: { height: RING, justifyContent: 'center' },
  all: { width: LOGO, height: LOGO, borderRadius: LOGO / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  name: { width: ITEM - 6, textAlign: 'center' },
  pressed: { opacity: 0.6 },
}));
