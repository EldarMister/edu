// Parts of the «EDU AI» tab shared by its present form and the one of an earlier server.
import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { colors, fontSize, radius, spacing } from '@/theme';

export const som = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} с`;
export const count = (value: number) => value.toLocaleString('ru-RU');
export const when = (value: string | null | undefined) => value
  ? new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : null;

export function Notice({ text, danger = false, style }: { text: string; danger?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.notice, danger && styles.noticeDanger, style]}>
    <Text style={[styles.noticeText, danger && { color: colors.danger }]} translate>{text}</Text>
  </View>;
}

export function Fact({ label, value, tone, style }: { label: string; value: string; tone?: 'ok' | 'bad'; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.fact, style]}>
    <Text style={aiPlatformStyles.small} translate>{label}</Text>
    <Text style={[styles.factValue, tone === 'bad' ? { color: colors.danger } : tone === 'ok' ? { color: colors.success } : null]}>{value}</Text>
  </View>;
}

export type Column = { label: string; flex: number; right?: boolean };
/** A cell: a text, a text with a grey line under it, or a node of its own. */
export type Cell = string | { value: string; note?: string; strong?: boolean; bad?: boolean } | { node: React.ReactElement };

function CellText({ cell, column, first, card }: { cell: Cell; column: Column; first?: boolean; card?: boolean }) {
  if (typeof cell !== 'string' && 'node' in cell) return cell.node;
  const { value, note, strong, bad } = typeof cell === 'string' ? { value: cell, note: undefined, strong: false, bad: false } : cell;
  const align = { textAlign: column.right && !card ? 'right' as const : 'left' as const };
  return <>
    <Text style={[styles.cell, card && styles.cardValue, (first || strong) && styles.cellStrong, bad && { color: colors.danger }, align]}>{value}</Text>
    {note ? <Text style={[styles.note, align]}>{note}</Text> : null}
  </>;
}

/** A PWA table; on a phone its rows are blocks with labelled values, as the other long tables of the app. */
export function UsageTable({ columns, rows, style }: { columns: Column[]; rows: { key: string; cells: Cell[] }[]; style?: StyleProp<ViewStyle> }) {
  if (useRecordCards()) return <View style={style}>
    {rows.map((row, index) => <RecordCard key={row.key} first={index === 0} title={typeof row.cells[0] === 'string' ? row.cells[0] : <CellText cell={row.cells[0]} column={columns[0]} first card />}>
      {row.cells.slice(1).map((cell, place) => cell === '' ? null : <RecordMetric key={columns[place + 1].label} label={columns[place + 1].label}>
        <CellText cell={cell} column={columns[place + 1]} card />
      </RecordMetric>)}
    </RecordCard>)}
  </View>;
  const box = (column: Column) => ({ flex: column.flex, minWidth: 0 });
  return <View style={style}>
    <View style={styles.tableRow}>{columns.map((column) => <Text key={column.label} style={[aiPlatformStyles.headText, box(column), column.right && { textAlign: 'right' }]} translate>{column.label}</Text>)}</View>
    {rows.map((row) => <View key={row.key} style={[styles.tableRow, styles.tableLine]}>
      {row.cells.map((cell, index) => <View key={columns[index].label} style={box(columns[index])}><CellText cell={cell} column={columns[index]} first={index === 0} /></View>)}
    </View>)}
  </View>;
}

export const aiPlatformStyles = StyleSheet.create({
  small: { fontSize: 12, lineHeight: 20, color: colors.textMuted },
  headText: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textMuted },
  empty: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
});

const styles = StyleSheet.create({
  fact: { flexGrow: 1, flexBasis: 200, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  factValue: { marginTop: 2, fontSize: 17, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  notice: { borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.1)', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  noticeDanger: { borderColor: 'rgba(239,68,68,0.2)', backgroundColor: 'rgba(239,68,68,0.05)' },
  noticeText: { fontSize: fontSize.sm, lineHeight: 24, color: colors.textPrimary },
  tableRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.sm },
  tableLine: { borderTopWidth: 1, borderTopColor: colors.border },
  cell: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  cardValue: { color: colors.textPrimary },
  cellStrong: { fontWeight: '500', color: colors.textPrimary },
  note: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
});
