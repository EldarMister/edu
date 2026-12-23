import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layout } from '@/theme';
import { Fade } from './Fade';

/** Where the floating controls end: what is above `top` and below `bottom` lies under them. */
export function useBars() {
  const insets = useSafeAreaInsets();
  return {
    top: insets.top + layout.headerTop + layout.headerHeight,
    bottom: Math.max(insets.bottom, layout.tabBarBottom) + layout.tabBarHeight,
  };
}

/**
 * Floating controls at the top; the page scrolls under them and fades out towards the edge of the screen.
 * `titled` — there is a bare title among them: the page is gone by the time it gets there, or the two would mix.
 * `bare` — there is a photo under them, and nothing to fade out.
 */
export function Header({ titled = false, bare = false, children }: { titled?: boolean; bare?: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { top } = useBars();
  return (
    <>
      {bare ? null : <Fade edge="top" height={top + 10} solid={titled ? top - 12 : insets.top} />}
      <View style={[styles.header, { top: insets.top + layout.headerTop }]}>
        <View style={[styles.column, styles.controls]}>{children}</View>
      </View>
    </>
  );
}

/** `tabs` — the tab bar floats over the end of the page. Screens without it have a title at the top. */
export function ScrollScreen({ header, tabs = true, onEndNear, children }: {
  header: ReactNode;
  tabs?: boolean;
  onEndNear?: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const bars = useBars();
  const { top } = bars;
  const bottom = tabs ? bars.bottom : insets.bottom;
  return (
    <View style={styles.fill}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={onEndNear && (({ nativeEvent: { contentOffset, contentSize, layoutMeasurement: seen } }) => {
          if (contentOffset.y + seen.height > contentSize.height - 600) onEndNear();
        })}
        contentContainerStyle={{ paddingTop: top + 24, paddingBottom: bottom + 28 }}
      >
        <View style={styles.column}>{children}</View>
      </ScrollView>
      <Header titled={!tabs}>{header}</Header>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { position: 'absolute', left: 0, right: 0, pointerEvents: 'box-none' },
  column: { width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin },
  controls: { height: layout.headerHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', pointerEvents: 'box-none' },
});
