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

/** Floating controls at the top; the page scrolls under them and fades out towards the edge of the screen. */
export function Header({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { top } = useBars();
  return (
    <>
      <Fade edge="top" height={top + 10} solid={insets.top} />
      <View style={[styles.header, { top: insets.top + layout.headerTop }]}>
        <View style={[styles.column, styles.controls]}>{children}</View>
      </View>
    </>
  );
}

/** `tabs` — the tab bar floats over the end of the page. */
export function ScrollScreen({ header, tabs = true, children }: { header: ReactNode; tabs?: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bars = useBars();
  const { top } = bars;
  const bottom = tabs ? bars.bottom : insets.bottom;
  return (
    <View style={styles.fill}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + 24, paddingBottom: bottom + 28 }}
      >
        <View style={styles.column}>{children}</View>
      </ScrollView>
      <Header>{header}</Header>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { position: 'absolute', left: 0, right: 0, pointerEvents: 'box-none' },
  column: { width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin },
  controls: { height: layout.headerHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', pointerEvents: 'box-none' },
});
