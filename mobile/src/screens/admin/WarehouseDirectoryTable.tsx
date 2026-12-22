import React, { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { ActivityIndicator } from '@/components/themed';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { RecordCard, RecordMetric } from './RecordCards';
import { useTableRoom } from './reportSurface';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WorkspaceSearch } from './WorkspaceSearch';

export function WarehouseDirectorySearch({ label, value, onChange, placeholder = 'Быстрый поиск' }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return <WorkspaceSearch label={label} value={value} onChange={onChange} placeholder={placeholder} />;
}

export function WarehouseDirectorySort({ name = 'Название', ascending, onToggle }: {
  name?: string; ascending: boolean; onToggle: () => void;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={`Сортировать по названию: ${ascending ? 'от Я до А' : 'от А до Я'}`}
    onPress={onToggle} style={styles.sort}>
    <Text style={styles.header} translate>{name}</Text>
    <Text style={styles.muted}>{ascending ? '↑' : '↓'}</Text>
  </FastPressable>;
}

export type DirectoryColumn<T> = { key: string; title?: ReactNode; width: number; cell: (item: T) => ReactNode; footer?: ReactNode };

export function WarehouseDirectoryTable<T extends { id: string }>({ columns, rows }: {
  columns: DirectoryColumn<T>[]; rows: T[];
}) {
  const width = columns.reduce((sum, column) => sum + column.width, 0);
  // The name (when present) titles the block even where a «#» column comes first in the table; it also takes the spare room.
  const titled = columns.findIndex(({ key }) => key === 'name');
  // Phones: a table wider than the page becomes blocks — the first column names one, the rest follow as labelled values.
  const { cards, stretch, onLayout } = useTableRoom(width);
  if (cards && columns.length > 2) {
    const [name, ...others] = titled > 0 ? [columns[titled], ...columns.filter((_, index) => index !== titled)] : columns;
    // Row icons without a heading stand at the right of the name.
    const actions = others.find(({ key, title }) => key === 'actions' && title === undefined);
    const rest = others.filter((column) => column !== actions);
    const footed = rows.length > 0 && columns.some(({ footer }) => footer !== undefined);
    const footerValue = (footer: ReactNode) => typeof footer === 'string' ? <Text style={styles.footerText}>{footer}</Text> : footer;
    return <View onLayout={onLayout}>
      {typeof name.title === 'string' || name.title == null ? null : <View style={styles.cardSort}>{name.title}</View>}
      {rows.map((item, index) => <RecordCard key={item.id} first={index === 0} title={name.cell(item)} trailing={actions?.cell(item)}>
        {rest.map(({ key, title, cell }) => <RecordMetric key={key} label={title}>{cell(item)}</RecordMetric>)}
      </RecordCard>)}
      {footed ? <RecordCard title={name.footer !== undefined ? footerValue(name.footer) : <Text style={styles.footerText} translate>Итого</Text>}>
        {rest.filter(({ footer }) => footer !== undefined).map(({ key, title, footer }) => (
          <RecordMetric key={key} label={title}>{footerValue(footer)}</RecordMetric>
        ))}
      </RecordCard> : null}
    </View>;
  }
  const wide = (index: number) => columns[index].width + (index === Math.max(0, titled) ? stretch : 0);
  return <View onLayout={onLayout}><ScrollView horizontal keyboardShouldPersistTaps="handled">
    <View style={{ minWidth: width }}>
      <View style={[styles.tableRow, styles.tableHead]}>
        {columns.map(({ key, title }, index) => (
          <View key={key} style={[styles.cell, { width: wide(index) }]}>
            {typeof title === 'string' ? <Text style={styles.header} translate>{title}</Text> : title}
          </View>
        ))}
      </View>
      {rows.map((item) => <View key={item.id} style={styles.tableRow}>
        {columns.map(({ key, cell }, index) => (
          <View key={key} style={[styles.cell, { width: wide(index) }]}>
            {cell(item)}
          </View>
        ))}
      </View>)}
      {rows.length > 0 && columns.some(({ footer }) => footer !== undefined) ? <View style={[styles.tableRow, styles.tableFoot]}>
        {columns.map(({ key, footer }, index) => <View key={key} style={[styles.cell, { width: wide(index) }]}>
          {typeof footer === 'string' ? <Text style={styles.footerText}>{footer}</Text> : footer}
        </View>)}
      </View> : null}
    </View>
  </ScrollView></View>;
}

export function WarehouseDirectoryValue({ children, muted = false, singleLine = true }: {
  children: ReactNode; muted?: boolean; singleLine?: boolean;
}) {
  return <Text style={muted ? styles.muted : styles.cellValue} numberOfLines={singleLine ? 1 : undefined}>{children}</Text>;
}

/** PWA alert of a directory whose amounts failed: the message and «Повторить» on one line. */
export function WarehouseDirectoryAlert({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <View style={styles.alert}>
    <Text accessibilityRole="alert" style={styles.errorText} translate>{message}</Text>
    <FastPressable accessibilityRole="button" hitSlop={8} onPress={onRetry}><Text style={styles.linkText} translate>Повторить</Text></FastPressable>
  </View>;
}

export function WarehouseDirectoryLink({ label, accessibilityLabel, onPress, disabled, translate }: {
  label: string; accessibilityLabel?: string; onPress: () => void; disabled?: boolean; translate?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={styles.link}>
    <Text numberOfLines={1} style={[styles.linkText, disabled && styles.disabled]} translate={translate}>{label}</Text>
  </FastPressable>;
}

/** PWA DocumentField; `hint` is its InfoHint: the texts open under the «i» beside the label. */
export function WarehouseDirectoryField({ label, wide, translate = true, hint, children }: {
  label: string; wide: boolean; translate?: boolean; hint?: string[]; children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <View style={[styles.field, wide && styles.fieldWide]}>
    {hint ? <View style={[styles.labelHint, wide && styles.labelWide]}>
      <Text style={styles.label} translate={translate}>{label}</Text>
      <FastPressable accessibilityRole="button" accessibilityLabel={`${t(label)}: ${t('подробнее')}`} accessibilityState={{ expanded: open }}
        hitSlop={8} onPress={() => setOpen((value) => !value)}>
        <PwaIcon name="info" size={15} color={open ? colors.primary : colors.textMuted} />
      </FastPressable>
    </View> : <Text style={[styles.label, wide && styles.labelWide]} translate={translate}>{label}</Text>}
    <View style={styles.fieldControl}>
      {hint && open ? <View style={styles.hintBox}>{hint.map((text) => <Text key={text} style={styles.hintText} translate>{text}</Text>)}</View> : null}
      {children}
    </View>
  </View>;
}

export function WarehouseDirectorySection({ label, expanded, onPress }: {
  label: string; expanded: boolean; onPress: () => void;
}) {
  return <FastPressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress} style={styles.disclosure}>
    <PwaIcon name={expanded ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
    <Text style={styles.section} translate>{label}</Text>
  </FastPressable>;
}

/** PWA MissingDirectoryItem: the opened entry is no longer in the directory (archived or removed). */
export function WarehouseDirectoryUnavailable({ title, message, pending = false, error, onRetry, onClose }: {
  title: string; message: string; pending?: boolean; error?: unknown; onRetry?: () => void; onClose: () => void;
}) {
  return <WarehouseWorkspace title={title} onClose={onClose}>
    <View style={styles.unavailable}>
      {pending ? <ActivityIndicator color={colors.primary} />
        : error ? <>
          <Text accessibilityRole="alert" style={styles.errorText}>{apiError(error)}</Text>
          {onRetry ? <Button title="Повторить" variant="secondary" size="md" onPress={onRetry} /> : null}
        </> : <Text style={styles.unavailableText} translate>{message}</Text>}
    </View>
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  unavailable: { gap: spacing.sm, padding: spacing.md, alignItems: 'flex-start' },
  unavailableText: { color: colors.textSecondary, fontSize: 14 },
  errorText: { color: colors.danger, fontSize: 14 },
  alert: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38 },
  header: { color: colors.textMuted, fontWeight: '600', fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 13 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 47, borderBottomWidth: 1, borderBottomColor: colors.border },
  tableHead: { backgroundColor: colors.card },
  tableFoot: { borderTopWidth: 1 },
  cardSort: { paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  footerText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  cell: { paddingHorizontal: spacing.md, minHeight: 44, justifyContent: 'center' },
  cellValue: { color: colors.textPrimary, fontSize: 14, fontVariant: ['tabular-nums'] },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.primary, fontSize: 14 },
  disabled: { opacity: 0.5 },
  field: { gap: 6 },
  fieldWide: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  label: { color: colors.textSecondary, fontSize: 14 },
  labelWide: { width: 215 },
  labelHint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintBox: { gap: spacing.sm, marginBottom: spacing.sm, padding: spacing.md, borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.card },
  hintText: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  fieldControl: { flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: 470 },
  disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: 40, gap: spacing.sm },
  section: { color: colors.textPrimary, fontWeight: '500', fontSize: 14 },
});
