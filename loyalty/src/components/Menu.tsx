import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { makeStyles, useColors, useStrings } from '@/settings';
import { Glass } from './Glass';
import { Icon, type IconName } from './icons';
import { BACK, FALL, FRONT, RISE } from './LiquidBar';
import { T } from './Text';

const WIDTH = 224;
const ITEM = 44;
const TITLE = 32;
const LINE = 13;
const PAD = 6;
/** Round ends of the slider, and around them the corners of the menu. */
const ROUND = ITEM / 2;
/** How much a lifted slider outgrows its place. */
const GROW = 2;
/** A finger this far beside the menu chooses nothing. */
const AWAY = 48;
/** The slider is seen arriving before the menu closes. */
const ARRIVE_MS = 190;
/** Room for the shadow around the menu, and for the menu to swing out a little too far. */
const AIR = 32;
const SPRING = { mass: 1, damping: 26, stiffness: 340, reduceMotion: ReduceMotion.System };

export interface MenuGroup {
  title?: string;
  items: {
    key: string;
    label: string;
    /** Set for an item that does something instead of being one of the choices. */
    action?: boolean;
    icon?: IconName;
  }[];
}

export interface MenuState {
  /** What the menu belongs to, in the coordinates of the screen. */
  row: { x: number; y: number; width: number; height: number };
  label: string;
  groups: MenuGroup[];
  value: string;
  onPick: (key: string) => void;
}

type Box = ComponentRef<typeof View>;

/** The window coordinates of a view are not always those of the screen it is on. */
export function placeOf(view: Box | null, screen: Box | null, done: (row: MenuState['row']) => void) {
  screen?.measureInWindow((x0, y0) => view?.measureInWindow((x, y, width, height) => done({ x: x - x0, y: y - y0, width, height })));
}

/** Felt under the finger as the slider passes from item to item. */
const tick = () => { void Haptics.selectionAsync().catch(() => {}); };

/** Where the items stand: titles and lines lie between them. */
function rowsOf(groups: MenuGroup[]) {
  const rows: { key: string; choice: boolean; y: number }[] = [];
  let y = PAD;
  groups.forEach((group, g) => {
    y += (g ? LINE : 0) + (group.title ? TITLE : 0);
    for (const { key, action } of group.items) {
      rows.push({ key, choice: !action, y });
      y += ITEM;
    }
  });
  return { rows, whole: y + PAD };
}

/**
 * The slider that marks the choice. It follows a finger over the items and stretches on the way; what it stands on when the
 * finger is lifted is chosen. In a menu that scrolls it is taken by holding, or there would be no telling one from the other.
 */
function useSlider(rows: ReturnType<typeof rowsOf>['rows'], home: number, scrolls: boolean, onChoose: (key: string) => void) {
  const tops = rows.map(({ y }) => y);
  const start = home < 0 ? PAD : tops[home];
  const top = useSharedValue(start);
  const bottom = useSharedValue(start + ITEM);
  const lift = useSharedValue(0);
  const seen = useSharedValue(home < 0 ? 0 : 1);
  const target = useSharedValue(home);

  const settle = (i: number) => {
    'worklet';
    seen.value = withTiming(i < 0 ? 0 : 1, { duration: 120 });
    if (i < 0) return;
    const y = tops[i];
    if (seen.value === 0) {
      // There is nowhere for it to come from.
      top.value = y;
      bottom.value = y + ITEM;
      return;
    }
    const down = y >= top.value;
    top.value = withSpring(y, down ? BACK : FRONT);
    bottom.value = withSpring(y + ITEM, down ? FRONT : BACK);
  };
  const nearest = (y: number) => {
    'worklet';
    let best = 0;
    for (let i = 1; i < tops.length; i += 1) if (Math.abs(tops[i] - y) < Math.abs(tops[best] - y)) best = i;
    return best;
  };
  const take = (y: number) => {
    'worklet';
    lift.value = withSpring(1, RISE);
    target.value = nearest(y - ITEM / 2);
    settle(target.value);
  };

  const chosen = useRef(-1);
  const choose = (i: number) => {
    if (chosen.current >= 0) return;
    chosen.current = i;
    settle(i);
    setTimeout(() => onChoose(rows[i].key), ARRIVE_MS);
  };
  // Lifting the finger after a drag also counts as a press on the item where the drag began.
  const dragEnd = useRef(0);
  const markDrag = useCallback((over: boolean) => { dragEnd.current = over ? Date.now() : Infinity; }, []);
  const press = (i: number) => { if (Date.now() - dragEnd.current > 300) choose(i); };
  /** A touch that became neither a press nor a drag: the slider goes back. A press gets here first. */
  const release = () => { setTimeout(() => { if (chosen.current < 0) settle(home); }, 90); };

  const pan = Gesture.Pan()
    .onBegin((e) => { if (!scrolls) take(e.y); })
    .onStart((e) => {
      scheduleOnRN(markDrag, false);
      if (scrolls) take(e.y);
    })
    .onUpdate((e) => {
      if (e.x < -AWAY || e.x > WIDTH + AWAY || e.y < -AWAY || e.y > tops[tops.length - 1] + ITEM + AWAY) {
        if (target.value >= 0) settle(home);
        target.value = -1;
        return;
      }
      const y = Math.min(Math.max(e.y - ITEM / 2, tops[0]), tops[tops.length - 1]);
      const pull = Math.min(Math.abs(e.velocityY) / 70, 14);
      seen.value = withTiming(1, { duration: 120 });
      top.value = withSpring(y - (e.velocityY > 0 ? pull : 0), FRONT);
      bottom.value = withSpring(y + ITEM + (e.velocityY < 0 ? pull : 0), FRONT);
      const i = nearest(y);
      if (i !== target.value) scheduleOnRN(tick);
      target.value = i;
    })
    .onFinalize((_e, dragged) => {
      lift.value = withDelay(90, withSpring(0, FALL));
      if (!dragged) {
        if (!scrolls) scheduleOnRN(release);
        return;
      }
      scheduleOnRN(markDrag, true);
      if (target.value >= 0) scheduleOnRN(choose, target.value);
    });
  if (scrolls) pan.activateAfterLongPress(220);
  else pan.activeOffsetY([-6, 6]);

  const style = useAnimatedStyle(() => ({
    opacity: seen.value,
    height: bottom.value - top.value + GROW * 2 * lift.value,
    transform: [{ translateY: top.value - GROW * lift.value }, { scaleX: 1 + 0.02 * lift.value }],
  }));
  return { pan, press, style, top, lift };
}

/** The words under a lifted slider come a little closer. */
function Closer({ y, top, lift, children }: { y: number; top: SharedValue<number>; lift: SharedValue<number>; children: ReactNode }) {
  const styles = useStyles();
  const closer = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.06 * lift.value * Math.max(1 - Math.abs(top.value - y) / ITEM, 0) }],
  }));
  return <Animated.View style={[styles.words, closer]}>{children}</Animated.View>;
}

/** A glass menu that slides out from under what it belongs to; a tap beside it closes it. */
export function Menu({ menu: { row, label, groups, value, onPick }, onClose }: { menu: MenuState; onClose: () => void }) {
  const styles = useStyles();
  const { soft } = useColors();
  const t = useStrings();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0);
  useEffect(() => { shown.value = withSpring(1, SPRING); }, [shown]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);

  const { rows, whole } = rowsOf(groups);
  const edge = row.y + row.height + 4;
  const below = window.height - insets.bottom - 8 - edge;
  const above = row.y - insets.top - 12;
  const up = whole > below && above > below;
  const height = Math.min(whole, up ? above : below);
  const scrolls = whole > height;
  const slider = useSlider(rows, rows.findIndex((r) => r.choice && r.key === value), scrolls, (key) => { onClose(); onPick(key); });

  const reveal = useAnimatedStyle(() => ({ height: shown.value * (height + AIR), opacity: Math.min(shown.value * 3, 1) }));
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: (shown.value - 1) * height * 0.3 * (up ? -1 : 1) }] }));

  return (
    <Animated.View exiting={FadeOut.duration(170)} style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel={t.close} style={StyleSheet.absoluteFill} onPress={onClose} />
      <Animated.View
        style={[
          styles.window,
          { left: Math.max(row.x + row.width - WIDTH, 8) - AIR },
          up ? { bottom: window.height - row.y + 4 } : { top: edge },
          reveal,
        ]}
      >
        <Animated.View style={[styles.menu, { height }, up ? styles.fromBottom : styles.fromTop, slide]}>
          <Glass calm radius={ROUND + PAD} style={styles.fill}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              scrollEnabled={scrolls}
              style={{ height }}
              accessibilityRole="radiogroup"
              accessibilityLabel={label}
            >
              <GestureDetector gesture={slider.pan}>
                <View style={styles.items} collapsable={false}>
                  <Animated.View style={[styles.slider, slider.style]} />
                  {groups.map((group, g) => (
                    <View key={g}>
                      {g ? <View style={styles.line} /> : null}
                      {group.title ? <T variant="tab" soft style={styles.title}>{group.title}</T> : null}
                      {group.items.map(({ key, label: text, action, icon }) => {
                        const i = rows.findIndex((r) => r.key === key);
                        return (
                          <Pressable
                            key={key}
                            accessibilityRole={action ? 'button' : 'radio'}
                            aria-checked={action ? undefined : key === value}
                            onPress={() => slider.press(i)}
                            style={({ pressed }) => [styles.item, pressed && scrolls ? styles.pressed : null]}
                          >
                            <Closer y={rows[i].y} top={slider.top} lift={slider.lift}><T numberOfLines={1}>{text}</T></Closer>
                            {icon ? <Icon name={icon} size={18} color={soft} weight={2} /> : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </GestureDetector>
            </ScrollView>
          </Glass>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const useStyles = makeStyles((colors) => ({
  window: { position: 'absolute', width: WIDTH + AIR * 2, overflow: 'hidden' },
  menu: { position: 'absolute', left: AIR, width: WIDTH },
  fromTop: { top: 0 },
  fromBottom: { bottom: 0 },
  fill: { flex: 1 },
  items: { paddingVertical: PAD },
  line: { height: 1, marginVertical: (LINE - 1) / 2, marginHorizontal: PAD + 14, backgroundColor: colors.drop },
  title: { height: TITLE, paddingTop: 12, paddingHorizontal: PAD + 14, textTransform: 'uppercase', letterSpacing: 0.4 },
  item: { height: ITEM, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: PAD + 14 },
  slider: { position: 'absolute', left: PAD, right: PAD, top: 0, borderRadius: ROUND, backgroundColor: colors.drop, pointerEvents: 'none' },
  words: { flex: 1, transformOrigin: 'left' },
  pressed: { opacity: 0.5 },
}));
