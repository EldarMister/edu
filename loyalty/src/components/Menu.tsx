import { useEffect, type ComponentRef } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles, useColors, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Glass } from './Glass';
import { Icon, type IconName } from './icons';
import { T } from './Text';

const WIDTH = 224;
const ITEM = 44;
const TITLE = 32;
const LINE = 13;
const PAD = 6;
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

  const whole = groups.reduce((sum, g) => sum + g.items.length * ITEM + (g.title ? TITLE : 0), PAD * 2 + (groups.length - 1) * LINE);
  const edge = row.y + row.height + 4;
  const below = window.height - insets.bottom - 8 - edge;
  const above = row.y - insets.top - 12;
  const up = whole > below && above > below;
  const height = Math.min(whole, up ? above : below);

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
          <Glass calm radius={layout.radius} style={styles.fill}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              scrollEnabled={whole > height}
              style={{ height }}
              contentContainerStyle={styles.items}
              accessibilityRole="radiogroup"
              accessibilityLabel={label}
            >
              {groups.map((group, g) => (
                <View key={g}>
                  {g ? <View style={styles.line} /> : null}
                  {group.title ? <T variant="tab" soft style={styles.title}>{group.title}</T> : null}
                  {group.items.map(({ key, label: text, action, icon }) => {
                    const on = !action && key === value;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole={action ? 'button' : 'radio'}
                        aria-checked={action ? undefined : on}
                        onPress={() => { onClose(); onPick(key); }}
                        style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}
                      >
                        <View style={styles.tick}>
                          {on ? <Icon name="check" size={18} weight={2} /> : icon ? <Icon name={icon} size={18} color={soft} weight={2} /> : null}
                        </View>
                        <T numberOfLines={1}>{text}</T>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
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
  line: { height: 1, marginVertical: (LINE - 1) / 2, marginHorizontal: 16, backgroundColor: colors.drop },
  title: { height: TITLE, paddingTop: 12, paddingHorizontal: 16, textTransform: 'uppercase', letterSpacing: 0.4 },
  item: { height: ITEM, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  tick: { width: 18 },
  pressed: { opacity: 0.5 },
}));
