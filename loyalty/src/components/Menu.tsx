import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '@/settings';
import { layout } from '@/theme';
import { Glass } from './Glass';
import { Icon } from './icons';
import { T } from './Text';

const WIDTH = 208;
const ITEM = 48;
const PAD = 6;
const SPRING = { mass: 1, damping: 20, stiffness: 340, reduceMotion: ReduceMotion.System };

export interface MenuState {
  /** The row the menu belongs to, in the coordinates of the screen. */
  row: { x: number; y: number; width: number; height: number };
  label: string;
  options: { key: string; label: string }[];
  value: string;
  onPick: (key: string) => void;
}

/** A glass menu at the right end of its row; a tap beside it closes it. */
export function Menu({ menu: { row, label, options, value, onPick }, onClose }: { menu: MenuState; onClose: () => void }) {
  const t = useStrings();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0);
  useEffect(() => { shown.value = withSpring(1, SPRING); }, [shown]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);

  const height = options.length * ITEM + PAD * 2;
  const below = row.y + row.height;
  const up = below + height > window.height - insets.bottom - 8;
  const grown = useAnimatedStyle(() => ({ opacity: Math.min(shown.value * 1.6, 1), transform: [{ scale: 0.5 + shown.value * 0.5 }] }));

  return (
    <Animated.View exiting={FadeOut.duration(130)} style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel={t.close} style={StyleSheet.absoluteFill} onPress={onClose} />
      <Animated.View
        style={[
          styles.place,
          { left: row.x + row.width - WIDTH, top: up ? row.y - height : below, transformOrigin: up ? 'right bottom' : 'right top' },
          grown,
        ]}
      >
        <Glass radius={layout.radius} contentStyle={styles.items}>
          <View accessibilityRole="radiogroup" accessibilityLabel={label}>
            {options.map((option) => (
              <Pressable
                key={option.key}
                accessibilityRole="radio"
                aria-checked={option.key === value}
                onPress={() => { onPick(option.key); onClose(); }}
                style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}
              >
                <View style={styles.tick}>{option.key === value ? <Icon name="check" size={18} weight={2} /> : null}</View>
                <T>{option.label}</T>
              </Pressable>
            ))}
          </View>
        </Glass>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', width: WIDTH },
  items: { paddingVertical: PAD },
  item: { height: ITEM, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  tick: { width: 18 },
  pressed: { opacity: 0.5 },
});
