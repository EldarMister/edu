import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useStore, type StoreApi } from 'zustand';
import { colors, useThemeColor, useThemedStyle } from '@/theme';
import { HandPointerContext, type HandPointerState } from './context';

// Camera samples arrive every 80–400 ms. The cursor glides to each one on the UI thread instead of
// jumping, which is what made it look laggy on slower kitchen tablets.
const GLIDE = { duration: 110, easing: Easing.out(Easing.quad) };
const CURSOR = 30;

/** Also mounted inside native Modal windows, where the board overlay cannot draw. */
export function HandPointer() {
  const store = React.useContext(HandPointerContext);
  return store ? <HandPointerOverlay store={store} /> : null;
}

function HandPointerOverlay({ store }: { store: StoreApi<HandPointerState> }) {
  const root = React.useRef<View>(null);
  const [origin, setOrigin] = React.useState({ x: 0, y: 0 });
  // Only a new highlighted control re-renders; the cursor itself never goes through React.
  const highlight = useStore(store, state => state.highlight);
  const x = useSharedValue(0), y = useSharedValue(0), shown = useSharedValue(0), locked = useSharedValue(0);
  const originX = useSharedValue(0), originY = useSharedValue(0);
  const cursorSurface = useThemedStyle(styles.cursor);
  const mapColor = useThemeColor();
  const fill = mapColor('rgba(0,91,255,0.15)', 'backgroundColor') as string;
  const pinchFill = mapColor('rgba(0,91,255,0.55)', 'backgroundColor') as string;

  React.useEffect(() => {
    const follow = (cursor: HandPointerState['cursor'], previous: HandPointerState['cursor']) => {
      if (!cursor) { shown.value = 0; return; }
      if (!previous) {
        // A hand that comes back appears where it is, not gliding in from where it was lost.
        x.value = cursor.x; y.value = cursor.y; locked.value = cursor.locked ? 1 : 0;
      } else {
        x.value = withTiming(cursor.x, GLIDE); y.value = withTiming(cursor.y, GLIDE);
        if (previous.locked !== cursor.locked) locked.value = withTiming(cursor.locked ? 1 : 0, GLIDE);
      }
      shown.value = 1;
    };
    follow(store.getState().cursor, null);
    return store.subscribe((state, previous) => {
      if (state.cursor !== previous.cursor) follow(state.cursor, previous.cursor);
    });
  }, [locked, shown, store, x, y]);

  const cursorStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    backgroundColor: interpolateColor(locked.value, [0, 1], [fill, pinchFill]),
    transform: [
      { translateX: x.value - originX.value - CURSOR / 2 },
      { translateY: y.value - originY.value - CURSOR / 2 },
      { scale: 1 - locked.value * 0.2 },
    ],
  }));

  return <View ref={root} pointerEvents="none" collapsable={false} style={styles.overlay} onLayout={() => {
    root.current?.measureInWindow((left, top) => {
      originX.value = left; originY.value = top;
      setOrigin(current => current.x === left && current.y === top ? current : { x: left, y: top });
    });
  }}>
    {highlight && <View style={[styles.highlight, { left: highlight.bounds.x - origin.x, top: highlight.bounds.y - origin.y, width: highlight.bounds.width, height: highlight.bounds.height }]} />}
    <Animated.View style={[cursorSurface, cursorStyle]} />
  </View>;
}
const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 10000 },
  cursor: { position: 'absolute', left: 0, top: 0, width: CURSOR, height: CURSOR, borderRadius: CURSOR / 2, borderWidth: 2, borderColor: colors.primary },
  highlight: { position: 'absolute', borderRadius: 8, borderWidth: 2, borderColor: colors.primary },
});
