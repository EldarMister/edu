import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, useThemeColor } from '@/theme';
import { ColumnCheckbox, ColumnMenu } from './ColumnPopover';

/** Port of PWA StatisticsBlocks.tsx: parts shared by the overview of the statistics and the page of expenses, so that both look and behave the same. */

/** Which figures and blocks of a page the user keeps on the screen; remembered on this device. */
export function useShownBlocks(page: string) {
  const [hiddenList, setHiddenList] = useColumnPreference<string>(page, []);
  const hidden = new Set(hiddenList);
  return {
    shown: (key: string) => !hidden.has(key),
    setShown: (key: string, on: boolean) => {
      const next = new Set(hidden);
      if (on) next.delete(key); else next.add(key);
      setHiddenList([...next]);
    },
    reset: () => setHiddenList([]),
  };
}

export function BlockSettings({ groups, shown, setShown, onReset }: {
  groups: { title: string; items: (readonly [key: string, label: string])[] }[];
  shown: (key: string) => boolean; setShown: (key: string, on: boolean) => void; onReset: () => void;
}) {
  return <ColumnMenu label="Показывать на экране" title="Показывать на экране" onReset={onReset}>
    {groups.map(({ title, items }, index) => <View key={title}>
      <Text style={[styles.menuSection, index > 0 && styles.menuSectionNext]} translate>{title}</Text>
      {items.map(([key, label]) => (
        <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{label}</ColumnCheckbox>
      ))}
    </View>)}
  </ColumnMenu>;
}

export type Figure = { key: string; label: string; value: string; delta: number | null; plain?: boolean; hint?: string; color?: string };

/** Three figures stand in a row from a tablet on, four only on a wide screen, two by two before it. */
function mainRows(main: Figure[], width: number) {
  if (main.length === 4 && width < 1280) return [main.slice(0, 2), main.slice(2)];
  // A phone has two columns: with three figures the first takes a whole row, the other two share the next one.
  if (main.length === 3 && width < 640) return [main.slice(0, 1), main.slice(1)];
  return main.length ? [main] : [];
}

/** The figures of a period in one card: the main ones large, what explains them, then the counters. */
export function SummaryCard({ main, counters, swatches, details, extra, footnote = [] }: {
  main: Figure[]; counters: Figure[]; swatches?: boolean; details?: React.ReactNode; extra?: React.ReactNode;
  /** Lines under the card, without the empty ones. */
  footnote?: (string | null | undefined | false)[];
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const sm = width >= 640;
  const notes = footnote.filter((line): line is string => !!line);
  if (!main.length && !counters.length && !extra) return null;
  return <View style={[styles.panel, sm && styles.panelWide]} accessibilityLabel={t('Итоги периода')}>
    {main.length ? <View style={styles.figureRows}>
      {mainRows(main, width).map((row, rowIndex) => <View key={rowIndex} style={styles.figureRow}>
        {row.map((item, index) => <View key={item.key} style={[styles.figure, index > 0 && (sm ? styles.figureDividedWide : styles.figureDivided)]}>
          <View style={styles.figureLabelRow}>
            {swatches && item !== main[0] && item.color ? <View style={[styles.figureSwatch, { backgroundColor: item.color }]} /> : null}
            <Text style={styles.figureLabel} numberOfLines={1} translate>{item.label}</Text>
          </View>
          <View style={styles.figureValueRow}>
            <Text style={[styles.figureValue, sm && styles.figureValueWide]} numberOfLines={1}>{item.value}</Text>
            {item.delta != null ? <TrendPill value={item.delta} plain={item.plain} /> : null}
          </View>
          {item.hint ? <Text style={styles.figureHint}>{item.hint}</Text> : null}
        </View>)}
        {/* One figure on a phone keeps half the width, as in a two-column grid. */}
        {!sm && main.length === 1 ? <View style={styles.figure} /> : null}
      </View>)}
    </View> : null}
    {details}
    {extra}
    {counters.length ? <View style={main.length || extra ? styles.divided : undefined}><SummaryFigures items={counters} /></View> : null}
    {notes.length ? <View style={styles.footnote}>
      {notes.map((line) => <Text key={line} style={styles.footnoteText}>{line}</Text>)}
    </View> : null}
  </View>;
}

export function SummaryFigures({ items }: { items: Figure[] }) {
  const { width } = useWindowDimensions();
  const columns = width >= 1024 ? 5 : width >= 640 ? 3 : 2;
  return <View style={styles.figureRows}>
    {Array.from({ length: Math.ceil(items.length / columns) }, (_, row) => <View key={row} style={styles.figureRow}>
      {Array.from({ length: columns }, (_cell, column) => {
        const item = items[row * columns + column];
        return item ? <View key={item.key} style={styles.figure}>
          <Text style={styles.counterLabel} numberOfLines={1} translate>{item.label}</Text>
          <View style={styles.counterValueRow}>
            <Text style={styles.counterValue} numberOfLines={1}>{item.value}</Text>
            {item.delta != null ? <TrendPill value={item.delta} plain={item.plain} /> : null}
          </View>
          {item.hint ? <Text style={styles.counterHint} numberOfLines={1}>{item.hint}</Text> : null}
        </View> : <View key={column} style={styles.figure} />;
      })}
    </View>)}
  </View>;
}

/** The PWA `.card` of the workspace; from a tablet on it has more room inside. */
export function Card({ children }: { children: React.ReactNode }) {
  const wide = useWindowDimensions().width >= 640;
  return <View style={[styles.panel, wide && styles.panelWide]}>{children}</View>;
}

export function Panel({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return <Card>
    <View style={styles.panelHead}>
      <Text style={styles.panelHeadTitle} numberOfLines={1} translate>{title}</Text>
      {note == null ? null : typeof note === 'string' ? <Text style={styles.panelNote}>{note}</Text> : note}
    </View>
    {children}
  </Card>;
}

export function Empty({ children }: { children: string }) {
  return <Text style={styles.empty}>{children}</Text>;
}

export function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <View style={styles.errorCard}>
    <Text style={styles.errorText} accessibilityRole="alert">{apiError(error)}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={onRetry} />
  </View>;
}

/** Growth is green and a fall is red; for a cost neither is good or bad, so `plain` keeps it neutral. */
export function TrendPill({ value, plain = false }: { value: number; plain?: boolean }) {
  const mapColor = useThemeColor();
  const flat = value === 0;
  const positive = value > 0;
  const neutral = flat || plain;
  const bg = neutral ? colors.background : positive ? colors.successSoft : colors.dangerSoft;
  const fg = neutral ? colors.textMuted : positive ? colors.success : colors.danger;
  return (
    <View style={[styles.trendPill, { backgroundColor: bg }]}>
      {!flat ? <Svg width={11} height={11} viewBox="0 0 24 24" fill="none" style={positive ? undefined : styles.trendDown}>
        <Path d="M12 19V5M5 12l7-7 7 7" stroke={mapColor(fg)} strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
      </Svg> : null}
      <Text style={[styles.trendText, { color: fg }]}>
        {positive ? '+' : ''}
        {value}%
      </Text>
    </View>
  );
}

export function DashboardGrid({ columns, gap = 12, children }: { columns: number; gap?: number; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  const rowCount = Math.ceil(items.length / columns);
  return (
    <View style={{ gap }}>
      {Array.from({ length: rowCount }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: columns }, (_, column) => (
            <View key={column} style={{ flex: 1, minWidth: 0 }}>
              {items[row * columns + column]}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The page and its block headings, the same on both pages. */
export const blockStyles = StyleSheet.create({
  // PWA poster-workspace main: 16px 20px 0, on phones 16px 12px 0.
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24, gap: 16 },
  contentPhone: { paddingHorizontal: 12 },
  blocks: { gap: 16 },
  trendHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 16, rowGap: 8, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  link: { fontSize: 14, fontWeight: '500', color: colors.primary },
});

const styles = StyleSheet.create({
  menuSection: { paddingHorizontal: 4, paddingTop: 2, paddingBottom: 4, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  menuSectionNext: { marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },

  // PWA .poster-workspace .card: no border, no corners, no shadow.
  panel: { flexGrow: 1, backgroundColor: colors.white, padding: 16 },
  panelWide: { padding: 20 },
  panelHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  panelHeadTitle: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  panelNote: { flexShrink: 0, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  empty: { paddingVertical: 40, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  errorCard: { gap: 12, padding: 20, backgroundColor: colors.card },
  errorText: { color: colors.danger, fontSize: fontSize.sm },

  figureRows: { gap: 16 },
  figureRow: { flexDirection: 'row', gap: 16 },
  figure: { flex: 1, minWidth: 0 },
  figureDivided: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 16 },
  figureDividedWide: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 20 },
  figureLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  figureSwatch: { width: 10, height: 10, borderRadius: 3 },
  figureLabel: { flexShrink: 1, fontSize: 13, color: colors.textMuted },
  figureValueRow: { marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 4 },
  figureValue: { flexShrink: 1, fontSize: 24, lineHeight: 30, fontWeight: '600', color: colors.textPrimary },
  figureValueWide: { fontSize: 26, lineHeight: 32 },
  figureHint: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  divided: { marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.border },
  counterLabel: { fontSize: 12, color: colors.textMuted },
  counterValueRow: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  counterValue: { flexShrink: 1, fontSize: 17, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  counterHint: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  footnote: { marginTop: 16 },
  footnoteText: { fontSize: 12, lineHeight: 16, color: colors.textMuted },

  // PWA TrendPill: h-6 rounded-full px-2 text-[12px].
  trendPill: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, borderRadius: radius.pill, paddingHorizontal: 8 },
  trendDown: { transform: [{ rotate: '180deg' }] },
  trendText: { fontSize: 12, lineHeight: 14, fontWeight: '600' },
});
