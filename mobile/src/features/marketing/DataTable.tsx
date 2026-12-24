import React, { type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { colors, spacing } from '@/theme';

export type TableColumn = {
  key: string;
  label: string;
  numeric?: boolean;
  /** Its share of the width; `width` keeps a column narrow. */
  flex?: number;
  width?: number;
  /** The heading of a record on a phone; the first column when none is. */
  main?: boolean;
};

/** A plain table inside a card of the PWA: columns on a tablet, a record per row on a phone, as the registers do. */
export function DataTable({ columns, rows, empty, actionWidth = 48, flush = false }: {
  columns: TableColumn[]; rows: { id: string; cells: Record<string, ReactNode>; action?: ReactNode }[]; empty?: string; actionWidth?: number;
  /** Inside a box with its own padding: on a phone the records reach its text edge. */
  flush?: boolean;
}) {
  const cards = useRecordCards();
  const main = columns.find((column) => column.main) ?? columns[0];
  const content = (cell: ReactNode, style: object) => typeof cell === 'string' || typeof cell === 'number' ? <Text style={style}>{cell}</Text> : cell;
  if (cards) {
    if (!rows.length) return empty ? <Text style={styles.empty} translate>{empty}</Text> : null;
    return <View style={flush && styles.flush}>{rows.map(({ id, cells, action }, index) => <RecordCard key={id} first={!index} trailing={action || undefined}
      title={content(cells[main.key], styles.title)}>
      {columns.filter((column) => column !== main).map(({ key, label }) => <RecordMetric key={key} label={label}>{content(cells[key], styles.value)}</RecordMetric>)}
    </RecordCard>)}</View>;
  }
  const actions = rows.some(({ action }) => !!action);
  const place = ({ flex = 1, width, numeric }: TableColumn) => [styles.cell, width ? { width } : { flex, minWidth: 0 }, numeric && styles.numericCell];
  return <View>
    <View style={[styles.row, styles.head]}>
      {columns.map((column) => <View key={column.key} style={place(column)}>
        <Text style={[styles.headText, column.numeric && styles.numeric]} translate>{column.label}</Text>
      </View>)}
      {actions ? <View style={{ width: actionWidth }} /> : null}
    </View>
    {rows.map(({ id, cells, action }) => <View key={id} style={styles.row}>
      {columns.map((column) => <View key={column.key} style={place(column)}>
        {content(cells[column.key], column.numeric ? [styles.value, styles.numeric] : styles.value)}
      </View>)}
      {actions ? <View style={[styles.action, { width: actionWidth }]}>{action}</View> : null}
    </View>)}
    {!rows.length && empty ? <Text style={styles.empty} translate>{empty}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  flush: { marginHorizontal: -spacing.md },
  row: { minHeight: 40, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { minHeight: 36 },
  headText: { fontSize: 12, color: colors.textMuted },
  cell: { paddingHorizontal: 10, paddingVertical: spacing.sm, justifyContent: 'center' },
  numericCell: { alignItems: 'flex-end' },
  numeric: { textAlign: 'right' },
  title: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  value: { fontSize: 14, lineHeight: 20, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  action: { alignItems: 'flex-end' },
  empty: { paddingVertical: 32, textAlign: 'center', fontSize: 14, color: colors.textMuted },
});
