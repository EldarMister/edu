// Shared pieces of the «Atlas» cabinet: PWA atlas.css (.atlas-note, .atlas-status, .atlas-chip, .atlas-state) and the
// qr-admin.css classes the cabinet borrows (.qr-segment, .qr-table, .qr-tile).
import React, { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import type { AtlasOrderStatus, AtlasPeriod } from '@/services/api/atlas';

export const ATLAS_PERIODS: { value: AtlasPeriod; label: string }[] = [
  { value: 'day', label: 'Сегодня' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
  { value: 'all', label: 'Всё время' },
];

export const ATLAS_STATUS_LABEL: Record<AtlasOrderStatus, string> = {
  PLACED: 'Новый',
  CONFIRMED: 'Принят',
  PREPARING: 'Готовится',
  READY: 'Готов',
  DELIVERING: 'В пути',
  COMPLETED: 'Выполнен',
  CANCELLED: 'Отменён',
};

/** PWA .qr-segment: the period switch. */
export function AtlasPeriods({ value, onChange }: { value: AtlasPeriod; onChange: (value: AtlasPeriod) => void }) {
  const t = useT();
  return (
    <View style={styles.segment} accessibilityLabel={t('Период')}>
      {ATLAS_PERIODS.map((item) => (
        <FastPressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: value === item.value }}
          style={[styles.segmentItem, value === item.value && styles.segmentItemActive]} onPress={() => onChange(item.value)}>
          <Text style={[styles.segmentText, value === item.value && styles.segmentTextActive]} translate>{item.label}</Text>
        </FastPressable>
      ))}
    </View>
  );
}

/**
 * CSS grid `repeat(auto-fill, minmax(min(100%, Npx), 1fr))`: as many equal columns of at least `min` as fit,
 * one column while the width is not measured yet.
 */
export function AutoGrid({ min, gap, children, style }: { min: number; gap: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [width, setWidth] = useState(0);
  const items = React.Children.toArray(children);
  const columns = width > 0 ? Math.max(1, Math.floor((width + gap) / (Math.min(min, width) + gap))) : 1;
  const cell = width > 0 ? Math.floor(((width - gap * (columns - 1)) / columns) * 100) / 100 : undefined;
  return (
    <View style={[styles.grid, { gap }, style]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {items.map((child, index) => (
        <View key={React.isValidElement(child) && child.key != null ? child.key : index} style={cell === undefined ? styles.cellFull : { width: cell }}>
          {child}
        </View>
      ))}
    </View>
  );
}

type Tone = 'warning' | 'danger';

/** PWA .atlas-note: a grey note, yellow for a warning, red for an error. */
export function AtlasNote({ tone, alert = false, children }: { tone?: Tone; alert?: boolean; children: ReactNode }) {
  return (
    <View style={[styles.note, tone === 'warning' && styles.noteWarning, tone === 'danger' && styles.noteDanger]}>
      <Text accessibilityRole={alert ? 'alert' : undefined}
        style={[styles.noteText, tone === 'warning' && styles.noteTextWarning, tone === 'danger' && styles.noteTextDanger]}>
        {children}
      </Text>
    </View>
  );
}

/** PWA .atlas-state: a value in a settings row, green or red for a state. */
export function AtlasState({ tone, alert = false, mono = false, children }: {
  tone?: 'success' | 'danger'; alert?: boolean; mono?: boolean; children: ReactNode;
}) {
  return (
    <Text accessibilityRole={alert ? 'alert' : undefined}
      style={[styles.state, mono && styles.mono, tone === 'success' && styles.stateSuccess, tone === 'danger' && styles.stateDanger]}>
      {children}
    </Text>
  );
}

/** PWA .atlas-chip: the kind of order. */
export function AtlasChip({ children }: { children: string }) {
  return <View style={styles.chip}><Text style={styles.chipText} translate>{children}</Text></View>;
}

/** PWA .atlas-status: the order status, blue for a new order, green when done, red when cancelled. */
export function AtlasStatusChip({ status }: { status: AtlasOrderStatus }) {
  const tone = status === 'PLACED' ? 'new' : status === 'READY' || status === 'COMPLETED' ? 'done' : status === 'CANCELLED' ? 'cancelled' : null;
  return (
    <View style={[styles.chip, tone === 'new' && styles.statusNew, tone === 'done' && styles.statusDone, tone === 'cancelled' && styles.statusCancelled]}>
      <Text style={[styles.chipText, tone === 'new' && styles.statusNewText, tone === 'done' && styles.statusDoneText,
        tone === 'cancelled' && styles.statusCancelledText]} translate>{ATLAS_STATUS_LABEL[status]}</Text>
    </View>
  );
}

/** The error of a failed list with «Повторить», as the PWA shows it. */
export function AtlasLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <View style={styles.error}>
      <Text accessibilityRole="alert" style={styles.errorText}>{apiError(error)}</Text>
      <Button title="Повторить" variant="secondary" size="md" onPress={onRetry} style={styles.button} />
    </View>
  );
}

export interface AtlasColumn {
  label: string;
  /** The first column is the name: left-aligned and wider; the others are numbers on the right. */
  flex?: number;
}

/** PWA .qr-table: a small table, the first column on the left, numbers on the right. */
export function AtlasTable({ columns, rows }: { columns: AtlasColumn[]; rows: { key: string; cells: ReactNode[] }[] }) {
  const cellStyle = (index: number): StyleProp<ViewStyle> => [styles.cell, { flex: columns[index]?.flex ?? (index === 0 ? 2 : 1) }];
  const textStyle = (index: number): StyleProp<TextStyle> => [styles.cellText, index > 0 && styles.cellNumber];
  return (
    <View>
      <View style={styles.row}>
        {columns.map((column, index) => (
          <View key={column.label} style={cellStyle(index)}>
            <Text style={[textStyle(index), styles.headText]} translate>{column.label}</Text>
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <View key={row.key} style={styles.row}>
          {row.cells.map((cell, index) => (
            <View key={index} style={[cellStyle(index), index > 0 && styles.cellRight]}>
              {typeof cell === 'string' || typeof cell === 'number' ? <Text style={textStyle(index)}>{cell}</Text> : cell}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export const atlasText = StyleSheet.create({
  muted: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  link: { color: colors.primary },
  body: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
});

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', alignSelf: 'flex-start', padding: 3, borderRadius: 10, backgroundColor: colors.background },
  segmentItem: { height: 30, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
  segmentItemActive: { backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { color: colors.textSecondary, fontSize: 14 },
  segmentTextActive: { color: colors.textPrimary, fontWeight: '500' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  cellFull: { width: '100%' },

  note: { maxWidth: 903, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.background },
  noteWarning: { backgroundColor: 'rgba(245, 158, 11, 0.12)' },
  noteDanger: { backgroundColor: 'rgba(239, 68, 68, 0.10)' },
  noteText: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  noteTextWarning: { color: colors.textPrimary },
  noteTextDanger: { color: colors.danger },

  state: { paddingTop: 8, color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  stateSuccess: { color: colors.success },
  stateDanger: { color: colors.danger },
  mono: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },

  chip: { alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: 9, borderRadius: 999, backgroundColor: colors.background },
  chipText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, fontWeight: '500' },
  statusNew: { backgroundColor: 'rgba(0, 91, 255, 0.14)' },
  statusNewText: { color: colors.primary },
  statusDone: { backgroundColor: 'rgba(22, 163, 74, 0.14)' },
  statusDoneText: { color: colors.success },
  statusCancelled: { backgroundColor: 'rgba(239, 68, 68, 0.12)' },
  statusCancelledText: { color: colors.danger },

  error: { gap: 12, alignItems: 'flex-start' },
  errorText: { color: colors.danger, fontSize: 14 },
  button: { height: 36, borderRadius: 8 },

  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  cell: { minWidth: 0, paddingVertical: 8, paddingHorizontal: 10 },
  cellRight: { alignItems: 'flex-end' },
  cellText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  cellNumber: { textAlign: 'right' },
  headText: { color: colors.textMuted, fontWeight: '500' },
});
