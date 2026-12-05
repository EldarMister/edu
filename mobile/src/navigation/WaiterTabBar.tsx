import React from 'react';
import { StyleSheet, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { SlidingTabIcon, type SlidingTabMotion } from '@/components/SlidingTabs';
import { colors, fontSize, useThemedStyle, waiterLayout } from '@/theme';
import type { WaiterTabParamList } from './types';

type RouteName = keyof WaiterTabParamList;

const ICONS: Record<RouteName, PwaIconName> = { Tables: 'grid', Menu: 'menu', Orders: 'list', Profile: 'user' };
const MOTIONS: Record<RouteName, SlidingTabMotion> = { Tables: 'hop', Menu: 'turn', Orders: 'pop', Profile: 'wave' };
// PWA SlidingTabs: пружина 330/27 (масса 1) и пилюля под иконкой 33px, не шире 60px.
const SPRING = { stiffness: 330, damping: 27, mass: 1 };
const PILL_HEIGHT = 33;
const PILL_TOP_OFFSET = 5;

type Slot = { center: number; width: number };

/**
 * Нижняя навигация терминала — порт PWA BottomNav (SlidingTabs iconPill draggable):
 * пилюля за иконкой пружинит к выбранной вкладке, её можно перетащить пальцем,
 * а иконка новой вкладки проигрывает своё движение (hop/turn/pop/wave).
 */
export function WaiterTabBar({
  state,
  descriptors,
  navigation,
  ordersCount,
  activeOverride,
  onActiveRouteChange,
}: BottomTabBarProps & {
  ordersCount: number;
  /** PWA: на «Корзине» ни одна вкладка не подсвечена (value = null). */
  activeOverride?: RouteName | null;
  onActiveRouteChange: (route: RouteName) => void;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const pillSurface = useThemedStyle(styles.pill);
  const routeName = state.routes[state.index]?.name as RouteName | undefined;
  const activeIndex = activeOverride === null ? -1 : state.index;
  const slots = React.useRef<(Slot | undefined)[]>([]);
  const centers = useSharedValue<number[]>([]);
  const center = useSharedValue(0);
  const target = useSharedValue(0);
  const width = useSharedValue(0);
  const visible = useSharedValue(0);
  const dragging = useSharedValue(false);
  const dragStart = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  const initialized = React.useRef(false);
  const suppressPress = React.useRef(false);

  React.useEffect(() => {
    if (routeName) onActiveRouteChange(routeName);
  }, [routeName, onActiveRouteChange]);

  const moveTo = React.useCallback((index: number) => {
    const slot = index >= 0 ? slots.current[index] : undefined;
    if (!slot) {
      visible.value = withTiming(0, { duration: 120 });
      return;
    }
    target.value = slot.center;
    visible.value = 1;
    if (!initialized.current || reduceMotion) {
      initialized.current = true;
      center.value = slot.center;
      width.value = slot.width;
      return;
    }
    center.value = withSpring(slot.center, SPRING);
    width.value = withTiming(slot.width, { duration: 160 });
  }, [center, reduceMotion, target, visible, width]);

  React.useEffect(() => {
    if (!dragging.value) moveTo(activeIndex);
  }, [activeIndex, dragging, moveTo]);

  const onSlotLayout = (index: number) => (event: LayoutChangeEvent) => {
    const { x, width: w } = event.nativeEvent.layout;
    slots.current[index] = { center: x + w / 2, width: Math.min(w * 0.8, 60) };
    centers.value = slots.current.map((slot) => slot?.center ?? 0);
    if (index === activeIndex) moveTo(activeIndex);
  };

  const select = React.useCallback((index: number) => {
    const route = state.routes[index];
    if (!route) return;
    const focused = state.index === index && activeOverride !== null;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
    else moveTo(activeIndex);
  }, [activeIndex, activeOverride, moveTo, navigation, state.index, state.routes]);

  const finishDrag = React.useCallback((nearest: number) => {
    setTimeout(() => { suppressPress.current = false; }, 350);
    if (nearest >= 0 && nearest !== activeIndex) select(nearest);
    else moveTo(activeIndex);
  }, [activeIndex, moveTo, select]);

  const beginDrag = React.useCallback(() => { suppressPress.current = true; }, []);

  const pan = Gesture.Pan()
    .enabled(activeIndex >= 0)
    .manualActivation(true)
    .onTouchesDown((event, gesture) => {
      'worklet';
      const touch = event.allTouches[0];
      const half = width.value / 2;
      if (!touch || !visible.value || touch.x < center.value - half || touch.x > center.value + half
        || touch.y < PILL_TOP_OFFSET || touch.y > PILL_TOP_OFFSET + PILL_HEIGHT) {
        gesture.fail();
        return;
      }
      dragStart.value = touch.x;
      dragOrigin.value = center.value;
    })
    .onTouchesMove((event, gesture) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch) return;
      const distance = touch.x - dragStart.value;
      if (!dragging.value) {
        if (Math.abs(distance) < 6) return;
        dragging.value = true;
        gesture.activate();
        runOnJS(beginDrag)();
      }
      const list = centers.value;
      if (!list.length) return;
      const next = Math.min(list[list.length - 1], Math.max(list[0], dragOrigin.value + distance));
      target.value = next;
      center.value = withSpring(next, SPRING);
    })
    .onTouchesUp((_event, gesture) => {
      'worklet';
      if (!dragging.value) gesture.fail();
      else gesture.end();
    })
    .onFinalize((_event, success) => {
      'worklet';
      if (!dragging.value) return;
      dragging.value = false;
      const list = centers.value;
      let nearest = 0;
      for (let index = 1; index < list.length; index++) {
        if (Math.abs(list[index] - target.value) < Math.abs(list[nearest] - target.value)) nearest = index;
      }
      runOnJS(finishDrag)(success ? nearest : -1);
    });

  const pillStyle = useAnimatedStyle(() => {
    const base = Math.max(1, width.value);
    // Растяжение по расстоянию до цели, как у PWA (скорость → вытянутая капля).
    const stretch = Math.min(base * 0.58, Math.abs(target.value - center.value) * 0.22);
    const squeeze = dragging.value ? 0.83 : 1;
    return {
      opacity: visible.value,
      width: base,
      transform: [
        { translateX: center.value - base / 2 },
        { scaleX: (base * squeeze + stretch) / base },
        { scaleY: squeeze - (stretch / base) * 0.17 },
      ],
    };
  });

  return (
    <View style={[styles.tabBar, { paddingBottom: insets.bottom }]}>
      <GestureDetector gesture={pan}>
        <View style={styles.tabBarRow} accessibilityRole="tablist" accessibilityLabel="Разделы">
          <Animated.View pointerEvents="none" style={[pillSurface, pillStyle]} />
          {state.routes.map((route, index) => {
            const name = route.name as RouteName;
            const focused = index === activeIndex;
            const options = descriptors[route.key]?.options;
            const label = typeof options?.tabBarLabel === 'string' ? options.tabBarLabel : options?.title ?? route.name;
            const color = focused ? colors.primary : colors.textMuted;
            const badge = name === 'Orders' ? ordersCount : 0;
            return (
              <FastPressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={focused ? { selected: true } : undefined}
                accessibilityLabel={options?.tabBarAccessibilityLabel ?? label}
                testID={options?.tabBarButtonTestID}
                onLayout={onSlotLayout(index)}
                onPressIn={() => { suppressPress.current = false; }}
                onPress={() => {
                  if (suppressPress.current) {
                    suppressPress.current = false;
                    return;
                  }
                  select(index);
                }}
                style={styles.tabButton}
              >
                <View style={styles.iconWrap}>
                  <SlidingTabIcon motion={MOTIONS[name]} active={focused}>
                    <PwaIcon name={ICONS[name]} size={22} color={color} />
                  </SlidingTabIcon>
                  {badge > 0 ? (
                    // A ring in the bar's colour sets the count off the icon, like a messenger's unread badge.
                    <View style={styles.ordersBadgeRing} pointerEvents="none">
                      <View style={styles.ordersBadge}>
                        <Text style={styles.ordersBadgeText} numberOfLines={1}>{badge > 99 ? '99+' : badge}</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.tabLabel, { color }]} numberOfLines={1} translate>
                  {label}
                </Text>
              </FastPressable>
            );
          })}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  tabBarRow: {
    height: waiterLayout.navBarHeight,
    flexDirection: 'row',
    position: 'relative',
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: PILL_TOP_OFFSET,
    height: PILL_HEIGHT,
    borderRadius: 12,
    backgroundColor: '#EDF4FF',
  },
  tabButton: {
    flex: 1,
    height: waiterLayout.navBarHeight,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    // PWA SlidingTabs item: py-2.5 gap-1, a 22px icon box and an 11px label at the body 1.4 line height.
    paddingTop: 10,
    paddingBottom: 10,
    gap: 4,
  },
  tabLabel: {
    fontSize: fontSize.nav,
    lineHeight: 15.4,
    fontWeight: '400',
  },
  iconWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ordersBadgeRing: {
    position: 'absolute',
    top: -9,
    left: 13,
    padding: 2,
    borderRadius: 12,
    backgroundColor: colors.white,
  },
  ordersBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  ordersBadgeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 15,
    includeFontPadding: false,
  },
});
