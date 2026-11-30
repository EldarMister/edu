import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import {
  useRemoveWriteoffReason, useStockDocuments, useWriteoffReasons, type StockDocument, type WriteoffReasonOption,
} from '@/services/api/stockDocuments';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { writeoffPostedTotals } from '@/utils/warehouseWriteoffForm';
import type { ReportPeriodPreset } from './ReportPeriodFilter';
import { WarehouseFilters } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import { WarehouseConfirmDialog, WarehouseReasonBadge, WarehouseRowIconButton, WarehouseRowMenu } from './WarehouseUiKit';
import { WriteoffReasonEditor } from './WarehouseWriteoffReasonField';

export type WriteoffReasonPeriod = { preset: ReportPeriodPreset; dateFrom?: string; dateTo?: string };

/** PWA WriteoffReasonsPage: reasons with their P&L block and posted write-off totals for the period. */
export function WarehouseWriteoffReasonsPage({ navigation, onSelect }: {
  navigation: ReactNode;
  onSelect: (id: string, period: WriteoffReasonPeriod) => void;
}) {
  const [editor, setEditor] = useState<WriteoffReasonOption | 'new' | null>(null);
  const [removing, setRemoving] = useState<WriteoffReasonOption | null>(null);
  const [search, setSearch] = useState('');
  const remove = useRemoveWriteoffReason();
  const period = useWarehouseListPeriod('all');
  const reasons = useWriteoffReasons();
  const documents = useStockDocuments('writeoff');
  const { canAction, canEditSection } = usePermissions();
  const wide = useWindowDimensions().width >= 768;
  const showCost = canAction('warehouseCosts');
  const editable = canEditSection('warehouse') && canAction('warehouseSettings');
  const term = search.trim().toLocaleLowerCase('ru');
  const rows = (reasons.data ?? []).filter(({ label }) => label.toLocaleLowerCase('ru').includes(term))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  const linked = new Map<string, StockDocument[]>();
  for (const item of documents.data ?? []) {
    const reason = item.writeoffReasonId ?? item.reason;
    if (!reason || !period.includes(item.effectiveAt ?? item.postedAt ?? item.createdAt)) continue;
    linked.set(reason, [...(linked.get(reason) ?? []), item]);
  }
  const total = writeoffPostedTotals(rows.flatMap(({ id }) => linked.get(id) ?? []));
  const cost = (summary: typeof total) => <View style={styles.right}>
    <Text style={styles.value}>{balanceMoney(summary.amount)}</Text>
    {summary.partial ? <Text style={styles.muted} translate>Неполная оценка</Text> : null}
  </View>;
  if (editor) return <WriteoffReasonEditor page reason={editor === 'new' ? undefined : editor}
    onClose={() => setEditor(null)} onSaved={() => setEditor(null)} />;
  const pending = reasons.isPending || documents.isPending;
  const error = reasons.error ?? documents.error;
  const actions = (reason: WriteoffReasonOption) => editable ? <View style={styles.actions}>
    {reason.custom ? <WarehouseRowIconButton icon="edit" label={`Редактировать причину «${reason.label}»`} onPress={() => setEditor(reason)} /> : null}
    <WarehouseRowMenu label={reason.label} actions={[{ label: 'Удалить', danger: true, onAction: () => { remove.reset(); setRemoving(reason); } }]} />
  </View> : null;
  return <View style={styles.stack}>
    {navigation}
    {editable ? <View style={styles.header}><Button title="Добавить причину" size="md" onPress={() => setEditor('new')} /></View> : null}
    <View style={styles.surface}>
      <View style={styles.toolbar}>
        <WarehouseFilters view="writeoff-reasons" filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: period.filter, clear: period.active ? period.reset : undefined },
        ]} />
        <View style={styles.search}>
          <PwaIcon name="search" size={15} color={colors.textMuted} />
          <TextInput accessibilityLabel="Поиск причин" placeholder="Поиск причин" value={search} onChangeText={setSearch}
            maxLength={120} style={styles.searchInput} />
        </View>
      </View>
      {pending ? <ActivityIndicator color={colors.primary} style={styles.loading} />
        : error ? <View style={styles.toolbar}>
          <Text accessibilityRole="alert" style={styles.error}>{apiError(error)}</Text>
          <Button title="Повторить" size="md" variant="secondary" onPress={() => { void reasons.refetch(); void documents.refetch(); }} />
        </View>
        : !rows.length ? <Text style={styles.empty} translate>Ничего не найдено</Text>
        : wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
          <View style={styles.table}>
            <View style={styles.tableRow}>
              <Text style={[styles.head, styles.name]} translate>Название</Text>
              <Text style={[styles.head, styles.block]} translate>Блок в P&L</Text>
              <Text style={[styles.head, styles.count, styles.alignRight]} translate>Проведено списаний</Text>
              {showCost ? <Text style={[styles.head, styles.amount, styles.alignRight]} translate>Стоимость продуктов</Text> : null}
              <View style={styles.actionsCell} />
            </View>
            {rows.map((reason) => {
              const summary = writeoffPostedTotals(linked.get(reason.id) ?? []);
              return <View key={reason.id} style={styles.tableRow}>
                <FastPressable accessibilityRole="button" style={styles.name} onPress={() => onSelect(reason.id, { preset: period.preset, ...period.range })}>
                  <WarehouseReasonBadge id={reason.id} translate={!reason.custom}>{reason.label}</WarehouseReasonBadge>
                </FastPressable>
                <Text style={[styles.value, styles.block]} translate>{reason.expense ? 'Расходы' : 'Себестоимость'}</Text>
                <Text style={[styles.value, styles.count, styles.alignRight]}>{summary.count}</Text>
                {showCost ? <View style={styles.amount}>{cost(summary)}</View> : null}
                <View style={styles.actionsCell}>{actions(reason)}</View>
              </View>;
            })}
            <View style={[styles.tableRow, styles.footer]}>
              <Text style={[styles.strong, styles.name]} translate>Итого</Text>
              <View style={styles.block} />
              <Text style={[styles.strong, styles.count, styles.alignRight]}>{total.count}</Text>
              {showCost ? <View style={styles.amount}>{cost(total)}</View> : null}
              <View style={styles.actionsCell} />
            </View>
          </View>
        </ScrollView>
        : <>
          {rows.map((reason) => {
            const summary = writeoffPostedTotals(linked.get(reason.id) ?? []);
            return <View key={reason.id} style={styles.card}>
              <View style={styles.spread}>
                <FastPressable accessibilityRole="button" style={styles.flex} onPress={() => onSelect(reason.id, { preset: period.preset, ...period.range })}>
                  <WarehouseReasonBadge id={reason.id} translate={!reason.custom}>{reason.label}</WarehouseReasonBadge>
                </FastPressable>
                {actions(reason)}
              </View>
              <Text style={styles.muted} translate>{reason.expense ? 'Расходы' : 'Себестоимость'}</Text>
              <View style={styles.spread}>
                <Text style={styles.muted}>Проведено списаний: {summary.count}</Text>
                {showCost ? cost(summary) : null}
              </View>
            </View>;
          })}
          <View style={[styles.card, styles.spread]}>
            <Text style={styles.strong}>Итого · {total.count}</Text>
            {showCost ? cost(total) : null}
          </View>
        </>}
    </View>
    {removing ? <WarehouseConfirmDialog title="Удалить причину списания?" pending={remove.isPending} error={remove.error}
      onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
      <Text style={styles.muted}>Причина «{removing.label}» исчезнет из списка выбора. Она сохранится в списаниях, в которых уже использована.</Text>
    </WarehouseConfirmDialog> : null}
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  header: { flexDirection: 'row', justifyContent: 'flex-end' },
  surface: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: 12 },
  search: { flexGrow: 1, minWidth: 180, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 4 },
  loading: { padding: spacing.lg },
  empty: { padding: spacing.lg, textAlign: 'center', color: colors.textMuted },
  error: { color: colors.danger },
  table: { minWidth: 640 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  footer: { borderTopWidth: 1 },
  head: { fontSize: 12, color: colors.textMuted },
  name: { width: 220, paddingRight: 8 },
  block: { width: 130 },
  count: { width: 140 },
  amount: { width: 160 },
  actionsCell: { width: 80, alignItems: 'flex-end' },
  alignRight: { textAlign: 'right' },
  right: { alignItems: 'flex-end' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  value: { fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  muted: { fontSize: 12, color: colors.textMuted },
  card: { gap: 6, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  flex: { flex: 1 },
});
