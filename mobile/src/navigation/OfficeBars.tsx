import React from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useThemeMode } from '@/theme/runtime';

/**
 * The bars over the cash desk's back office — port of PWA AdminApp `office` (.pos-office-bar of waiter/pos/pos.css):
 * the way back to the till, the sections the position opens and, under them, the pages of the open section.
 */
export interface OfficeTile { key: string; label: string }

// PWA pos.css --pos-*: the cash desk's own colours, black unless its light theme is on; plain views keep them unmapped.
const tones = {
  dark: { bg: '#000000', tile: '#333333', view: '#1F1F1F', press: '#474747', ink: '#FFFFFF' },
  light: { bg: '#D3D8DF', tile: '#FFFFFF', view: '#ECEFF3', press: '#E0E5EB', ink: '#14171C' },
} as const;
const ACCENT = '#2664D8';

export function OfficeBars({ sections, section, onSection, views, view, viewsLabel, onView, onBack }: {
  sections: OfficeTile[];
  section: string;
  onSection: (key: string) => void;
  /** Pages of the open section; a single one needs no bar. */
  views: OfficeTile[];
  view?: string;
  viewsLabel?: string;
  onView: (key: string) => void;
  onBack: () => void;
}) {
  const { top } = useSafeAreaInsets();
  const tone = tones[useThemeMode()];
  // Android «Назад» leaves for the till as the tile does. Registered once, before the page's own handlers, so an open
  // editor or a page with a way back of its own still answers first.
  const back = React.useRef(onBack);
  back.current = onBack;
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => subscription.remove();
  }, []);

  return <View style={{ backgroundColor: tone.bg, paddingTop: top }}>
    <View style={styles.bar}>
      <Tile label="Назад" tone={tone} fixed onPress={onBack} />
      <Tiles items={sections} current={section} label="Разделы" tone={tone} onSelect={onSection} />
    </View>
    {views.length > 1 ? <View style={[styles.bar, styles.sub]}>
      <Tiles key={section} items={views} current={view} label={viewsLabel} tone={tone} small onSelect={onView} />
    </View> : null}
  </View>;
}

type Tone = typeof tones[keyof typeof tones];

function Tiles({ items, current, label, tone, small, onSelect }: {
  items: OfficeTile[]; current?: string; label?: string; tone: Tone; small?: boolean; onSelect: (key: string) => void;
}) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false} keyboardShouldPersistTaps="handled"
    accessibilityRole="tablist" accessibilityLabel={label} style={styles.nav} contentContainerStyle={styles.navContent}>
    {items.map((item) => <Tile key={item.key} label={item.label} tone={tone} small={small} selected={item.key === current}
      onPress={() => onSelect(item.key)} />)}
  </ScrollView>;
}

function Tile({ label, tone, fixed, small, selected, onPress }: {
  label: string; tone: Tone; fixed?: boolean; small?: boolean; selected?: boolean; onPress: () => void;
}) {
  return <FastPressable accessibilityRole={fixed ? 'button' : 'tab'} accessibilityLabel={label}
    accessibilityState={fixed ? undefined : { selected: !!selected }} onPress={onPress} style={fixed ? styles.fixed : styles.grow}>
    {({ pressed }) => <View style={[styles.tile, small && styles.tileSmall, fixed && styles.tileFixed,
      { backgroundColor: selected ? ACCENT : pressed ? tone.press : small ? tone.view : tone.tile }]}>
      <Text style={[styles.text, small && styles.textSmall, { color: selected ? '#FFFFFF' : tone.ink }]} numberOfLines={1} translate>{label}</Text>
    </View>}
  </FastPressable>;
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 10, padding: 10 },
  sub: { paddingTop: 0 },
  nav: { flex: 1, borderRadius: 6, overflow: 'hidden' },
  navContent: { flexGrow: 1, gap: 2 },
  fixed: { width: 116 },
  grow: { flexGrow: 1, flexShrink: 0 },
  tile: { minHeight: 52, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  tileSmall: { minHeight: 40 },
  tileFixed: { borderRadius: 6 },
  text: { fontSize: 15, lineHeight: 19, fontWeight: '500', textAlign: 'center' },
  textSmall: { fontSize: 14, lineHeight: 18 },
});
