import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text } from '@/components/typography';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { qty, usePreparedIngredients, type PreparedIngredient, type WarehouseLocation } from '@/services/api/warehouse';
import {
  useProductionBatch, useProductionJournalPage, useProductionMutations, type ProductionBatch, type ProductionJournalRow,
} from '@/services/api/warehouseProduction';
import { unitLabel } from '@/services/api/warehouseUnits';
import { useAuth } from '@/store/auth';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { warehouseLocalTime, warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { PreparationCardEditor } from './WarehousePreparationTab';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { Select } from '@/components/Select';
import { balanceMoney } from '@/utils/warehouseBalance';
import { formatDocumentListDate } from './WarehouseDocumentRegister';
import { WarehouseFilters } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import {
  WarehouseDirectorySearch,
} from './WarehouseDirectoryTable';

type Editor = { kind: 'choose' } | { kind: 'produce'; item: Pick<PreparedIngredient, 'id' | 'name'> } | { kind: 'batch'; id: string }
  | { kind: 'recipe'; id: string };
type Props = {
  warehouseId?: string; locations: WarehouseLocation[]; warehouseFilter?: React.ReactNode; onResetWarehouse?: () => void;
  /** PWA editor=preparation&action=recipe|produce&id=… (menu «Рецептура выпуска» / «Провести производство»). */
  initialPreparation?: { action: 'recipe' | 'produce'; id: string };
};
const PAGE_SIZE = 50;

export function WarehouseProductionTab({ warehouseId, locations, warehouseFilter, onResetWarehouse, initialPreparation }: Props) {
  const { canAction } = usePermissions();
  const canProduce = canAction('warehouseProduce');
  const costs = canAction('warehouseCosts');
  const wide = useWindowDimensions().width >= 768;
  const defaultWarehouse = locations.find((item) => item.isDefault)?.id ?? locations[0]?.id;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  // PWA PreparationModal: «recipe» opens the preparation card, «produce» the production page titled «Заготовка» until loaded.
  const [editor, setEditor] = useState<Editor | null>(() => !initialPreparation ? null
    : initialPreparation.action === 'recipe' ? { kind: 'recipe', id: initialPreparation.id }
      : canProduce ? { kind: 'produce', item: { id: initialPreparation.id, name: 'Заготовка' } } : null);
  const period = useWarehouseListPeriod('all', 'Период', () => setPage(1));
  const query = useProductionJournalPage({ warehouseId, search: search.trim().slice(0, 160) || undefined,
    from: period.range.dateFrom, to: period.range.dateTo, status: status || undefined, sort, page, pageSize: PAGE_SIZE });
  const rows = query.data?.rows ?? [];
  const totalRows = query.data?.totalRows ?? 0;
  const currentPage = query.data?.page ?? 1;
  const lastPage = Math.ceil(totalRows / PAGE_SIZE);
  const close = () => setEditor(null);
  const openBatch = (id: string) => setEditor({ kind: 'batch', id });
  const filtered = !!(search || status || period.active || warehouseId);
  const emptyLabel = filtered ? 'По выбранным условиям производств нет.' : 'Производств пока нет.';
  const fields: { title: string; numeric?: boolean; width: number; show: (batch: ProductionJournalRow) => string }[] = [
    { title: 'Дата', width: 150, show: (batch) => formatDocumentListDate(batch.producedAt) },
    { title: 'Склад', width: 130, show: (batch) => batch.warehouseName ?? '—' },
    { title: 'Техкарты и полуфабрикаты', width: 210, show: (batch) => batch.ingredientName },
    { title: 'Комментарий', width: 150, show: (batch) => batch.comment ?? '—' },
    { title: 'Кол-во', width: 110, numeric: true, show: (batch) => qty(batch.actualQuantity, unitLabel(batch.unit)) },
    ...(costs ? [{ title: 'Сумма', width: 110, numeric: true, show: (batch: ProductionJournalRow) => batch.totalCost == null ? '—' : balanceMoney(batch.totalCost) }] : []),
    { title: 'Сотрудник', width: 140, show: (batch) => batch.actorName ?? '—' },
    { title: 'Статус', width: 120, show: (batch) => batch.reversedAt ? 'Сторнирована' : 'Проведена' },
  ];
  const update = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1); };
  const name = (batch: ProductionJournalRow) => <FastPressable accessibilityRole="button" onPress={() => openBatch(batch.id)} style={styles.nameButton}>
    <Text style={styles.link}>{batch.ingredientName}</Text>
    {batch.batchNumber ? <Text style={styles.muted}>№ {batch.batchNumber}</Text> : null}
  </FastPressable>;

  return <View style={styles.page}>
    <View style={styles.header}>
      {query.isSuccess ? <Text style={styles.muted}>Всего: {totalRows}</Text> : <View />}
      {canProduce ? <Button title="Произвести" size="md" disabled={!defaultWarehouse} onPress={() => setEditor({ kind: 'choose' })} /> : null}
    </View>
    <View style={styles.surface}>
      <View style={styles.toolbar}>
        <WarehouseFilters view="production" filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: period.filter, clear: period.active ? period.reset : undefined },
          { key: 'warehouse', label: 'Склад', defaultVisible: true, control: warehouseFilter,
            clear: warehouseId ? () => { onResetWarehouse?.(); setPage(1); } : undefined },
          { key: 'status', label: 'Статус производства', defaultVisible: true, clear: status ? () => update(setStatus)('') : undefined,
            control: <Select title="Статус производства" value={status} onChange={update(setStatus)} style={styles.filter}
              options={[{ value: '', label: 'Все статусы' }, { value: 'posted', label: 'Проведена' }, { value: 'reversed', label: 'Сторнирована' }]} /> },
        ]} />
        <View style={styles.search}><WarehouseDirectorySearch label="Поиск производства" value={search} onChange={update(setSearch)} /></View>
      </View>
      {query.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {query.isError ? <ProductionError message={apiError(query.error)} retry={() => void query.refetch()} /> : null}
      {query.isSuccess && !rows.length ? <Text style={styles.empty} translate>{emptyLabel}</Text> : null}
      {rows.length && wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
        <View>
          <View style={styles.tableRow}>
            {fields.map((field) => field.title === 'Дата'
              ? <FastPressable key={field.title} accessibilityRole="button" style={[styles.cell, { width: field.width }]}
                onPress={() => update(setSort)(sort === 'asc' ? 'desc' : 'asc')}>
                <Text style={styles.muted}>Дата {sort === 'asc' ? '↑' : '↓'}</Text></FastPressable>
              : <Text key={field.title} style={[styles.cell, styles.muted, { width: field.width }, field.numeric && styles.numeric]} translate>{field.title}</Text>)}
          </View>
          {rows.map((batch) => <View key={batch.id} style={styles.tableRow}>
            {fields.map((field) => <View key={field.title} style={[styles.cell, { width: field.width }]}>
              {field.title === 'Техкарты и полуфабрикаты' ? name(batch)
                : <Text style={[styles.text, field.numeric && styles.numeric]} translate={field.title === 'Статус'}>{field.show(batch)}</Text>}
            </View>)}
          </View>)}
        </View>
      </ScrollView> : rows.length ? <>
        <FastPressable accessibilityRole="button" style={styles.sortButton} onPress={() => update(setSort)(sort === 'asc' ? 'desc' : 'asc')}>
          <Text style={styles.link} translate>{sort === 'asc' ? 'Сначала старые' : 'Сначала новые'}</Text>
        </FastPressable>
        {rows.map((batch) => <View key={batch.id} style={styles.card}>
          {name(batch)}
          <View style={styles.values}>
            {fields.filter(({ title }) => title !== 'Техкарты и полуфабрикаты').map((field) => <View key={field.title} style={styles.metric}>
              <Text style={styles.muted} translate>{field.title}</Text>
              <Text style={styles.text} translate={field.title === 'Статус'}>{field.show(batch)}</Text>
            </View>)}
          </View>
        </View>)}
      </> : null}
      {lastPage > 1 ? <View style={styles.pagination} accessibilityLabel="Страницы производства">
        <Button title="Назад" size="md" variant="secondary" disabled={currentPage <= 1} onPress={() => setPage(currentPage - 1)} />
        <Text style={styles.muted}>{(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, totalRows)} из {totalRows}</Text>
        <Button title="Вперёд" size="md" variant="secondary" disabled={currentPage >= lastPage} onPress={() => setPage(currentPage + 1)} />
      </View> : null}
    </View>
    {editor?.kind === 'choose' ? <ChoosePreparation warehouseId={defaultWarehouse} onClose={close}
      onChoose={(item) => setEditor({ kind: 'produce', item })} /> : null}
    {editor?.kind === 'produce' ? <PreparationBatchSheet item={editor.item} warehouseId={defaultWarehouse} fixedWarehouse locations={locations}
      onClose={close} onBatch={openBatch} onProduced={openBatch} /> : null}
    {editor?.kind === 'recipe' ? <PreparationCardEditor id={editor.id} warehouseId={defaultWarehouse} onClose={close} /> : null}
    {editor?.kind === 'batch' ? <ProductionBatchPage key={editor.id} id={editor.id} locations={locations} onClose={close} /> : null}
  </View>;
}

function ChoosePreparation({ warehouseId, onClose, onChoose }: {
  warehouseId?: string; onClose: () => void; onChoose: (item: PreparedIngredient) => void;
}) {
  const query = usePreparedIngredients(warehouseId);
  const [search, setSearch] = useState('');
  const filter = search.trim().toLocaleLowerCase();
  const options = (query.data ?? []).filter((item) => item.mode !== 'virtual' && item.name.toLocaleLowerCase().includes(filter));
  return <WarehouseWorkspace title="Приготовить заготовку" onClose={onClose}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Field value={search} onChangeText={setSearch} placeholder="Название заготовки" accessibilityLabel="Поиск заготовки" />
      {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
      {query.isError ? <ProductionError message={apiError(query.error)} retry={() => void query.refetch()} /> : null}
      {options.map((item) => <FastPressable key={item.id} accessibilityRole="button" style={styles.choice}
        onPress={() => onChoose(item)}><Text style={styles.choiceText}>{item.name}</Text></FastPressable>)}
      {query.isSuccess && options.length === 0 ? <Text style={styles.muted} translate>
        {filter ? 'Заготовки не найдены.' : 'Добавьте товар с типом «Полуфабрикат», выберите учёт партиями и заполните рецептуру.'}
      </Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

export function ProductionBatchPage({ id, locations, onClose }: { id: string; locations: WarehouseLocation[]; onClose: () => void }) {
  const { canAction } = usePermissions();
  const role = useAuth((state) => state.user?.role);
  const query = useProductionBatch(id);
  const { reverse } = useProductionMutations();
  const reversing = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const batch = query.data;
  const canReverse = (role === 'OWNER' || role === 'ADMIN') && canAction('warehouseApprove');
  const showCosts = canAction('warehouseCosts');
  const location = locations.find((item) => item.id === batch?.warehouseId)?.name;

  async function reverseBatch() {
    if (!canReverse || !batch || batch.reversedAt || !reason.trim() || reversing.current) return;
    reversing.current = true;
    setError('');
    try {
      await reverse.mutateAsync({ id, reason: reason.trim() });
      setConfirm(false);
      setReason('');
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      reversing.current = false;
    }
  }

  function close() {
    if (reversing.current) return;
    if (confirm) {
      setConfirm(false);
      setReason('');
      setError('');
    } else onClose();
  }

  return <WarehouseWorkspace title={batch ? `Производство · ${batch.ingredientName}` : 'Производственная партия'} onClose={close}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
      {query.isError ? <ProductionError message={apiError(query.error)} retry={() => void query.refetch()} /> : null}
      {batch ? <>
        <Card style={styles.stack}>
          {batch.reversedAt ? <Text style={styles.warning}>{`Проведение отменено: ${batch.reverseReason ?? '—'}`}</Text> : null}
          {batch.reversalBlockedReason ? <Text style={styles.blocked}>{batch.reversalBlockedReason}</Text> : null}
          <Text style={styles.muted}>{`${batch.batchNumber ? `Партия № ${batch.batchNumber} · ` : ''}${warehouseTimeDisplay(batch.producedAt)}`}</Text>
          <Detail label="Склад" value={batch.warehouseName ?? location ?? '—'} />
          <Detail label="Сотрудник" value={batch.actorName ?? '—'} />
          <View style={styles.quantities}>
            <BatchQuantity label="План" value={qty(batch.plannedQuantity, unitLabel(batch.unit))} />
            <BatchQuantity label="Факт" value={qty(batch.actualQuantity, unitLabel(batch.unit))} />
            <BatchQuantity label="Отклонение" value={qty(batch.yieldDifference, unitLabel(batch.unit))} />
            {showCosts ? <BatchQuantity label="Себестоимость" value={cost(batch.totalCost)} /> : null}
          </View>
          {batch.comment ? <Detail label="Комментарий" value={batch.comment} /> : null}
          {batch.expiresAt ? <Detail label="Годен до" value={warehouseTimeDisplay(batch.expiresAt)} /> : null}
        </Card>
        <Card style={styles.stack}>
          <Text style={styles.heading} translate>Фактически использовано</Text>
          {batch.items?.actual?.map((item) => <Detail key={item.ingredientId} label={item.name} translateLabel={false}
            value={`${qty(item.quantity, unitLabel(item.unit))}${showCosts ? ` · ${cost(item.cost)}` : ''}`} />)}
        </Card>
        {canReverse && !batch.reversedAt ? <Card style={styles.stack}>
          {confirm ? <>
            <Field label="Причина отмены проведения производства" value={reason} onChangeText={setReason}
              maxLength={1000} multiline editable={!reverse.isPending} />
            <View style={styles.actions}>
              <Button title="Отменить проведение" variant="danger" size="md" disabled={!reason.trim()}
                loading={reverse.isPending} onPress={() => void reverseBatch()} />
              <Button title="Назад" variant="secondary" size="md" disabled={reverse.isPending} onPress={close} />
            </View>
          </> : <Button title="Отменить проведение" variant="secondary" size="md" disabled={!!batch.reversalBlockedReason}
            onPress={() => { setError(''); setConfirm(true); }} />}
        </Card> : null}
        <View style={styles.actions}><Button icon="adminPrinter" title="Печать" variant="secondary" size="md"
          onPress={() => { setError(''); void printBatch(batch, location, showCosts).catch((failure) => setError(apiError(failure))); }} /></View>
      </> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

function BatchQuantity({ label, value }: { label: string; value: string }) {
  return <View style={styles.quantity}><Text style={styles.muted} translate>{label}</Text>
    <Text style={styles.heading}>{value}</Text></View>;
}

function Detail({ label, value, translateLabel = true }: { label: string; value: string; translateLabel?: boolean }) {
  return <View style={styles.spread}>
    <Text style={[styles.muted, styles.grow]} translate={translateLabel}>{label}</Text>
    <Text style={styles.value}>{value}</Text>
  </View>;
}

function ProductionError({ message, retry }: { message: string; retry: () => void }) {
  return <View style={styles.stack}>
    <Text accessibilityRole="alert" style={styles.error}>{message}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={retry} />
  </View>;
}

function productionDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const { date: day, time } = warehouseLocalTime(date);
  const includeYear = day.slice(0, 4) !== warehouseLocalTime().date.slice(0, 4);
  const localDate = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek',
    year: includeYear ? 'numeric' : undefined });
  return `${localDate}, ${time}`;
}
const cost = (value: number | string | null) => value == null ? 'Неизвестно' : money(value);

function escape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function printBatch(batch: ProductionBatch, location: string | undefined, showCosts: boolean) {
  const unit = unitLabel(batch.unit);
  const metadata = [
    ['Партия', batch.batchNumber ?? batch.id], ['Дата', productionDate(batch.producedAt)],
    ['Склад', location], ['План', qty(batch.plannedQuantity, unit)], ['Факт', qty(batch.actualQuantity, unit)],
    ['Отклонение', qty(batch.yieldDifference, unit)], ['Себестоимость', showCosts ? cost(batch.totalCost) : undefined],
    ['Годен до', batch.expiresAt ? productionDate(batch.expiresAt) : undefined],
    ['Статус', batch.reversedAt ? `Сторнирована · ${batch.reverseReason ?? '—'}` : 'Проведена'],
  ].map(([label, value]) => value ? `<p>${label}: ${escape(value)}</p>` : '').join('');
  const items = (batch.items?.actual ?? []).map((item) => (
    `<li>${escape(item.name)} · ${escape(qty(item.quantity, unitLabel(item.unit)))}${showCosts ? ` · ${escape(cost(item.cost))}` : ''}</li>`
  )).join('');
  return Print.printAsync({ html: `<!doctype html><html lang="ru"><head><meta charset="UTF-8"></head><body>
    <h1>Производство · ${escape(batch.ingredientName)}</h1>${metadata}<h2>Фактически использовано</h2><ul>${items}</ul></body></html>` });
}

const styles = StyleSheet.create({
  blocked: { borderRadius: 8, padding: 12, fontSize: 14, color: colors.textSecondary, backgroundColor: colors.background },
  stack: { gap: spacing.sm },
  page: { gap: spacing.sm },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  loading: { padding: spacing.lg },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  cell: { paddingHorizontal: 10, paddingVertical: 8 },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  nameButton: { gap: 2 },
  link: { color: colors.primary, fontSize: 14 },
  text: { fontSize: 14, color: colors.textPrimary },
  sortButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md },
  card: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  values: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  metric: { width: '50%', paddingRight: 12, gap: 2 },
  pagination: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md },
  surface: { borderRadius: radius.lg, backgroundColor: colors.card },
  content: { gap: spacing.md, padding: spacing.md },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: spacing.md, gap: spacing.sm },
  search: { flexGrow: 1, flexBasis: 170, maxWidth: 300 },
  filter: { minWidth: 118, flexGrow: 1, flexBasis: 120, maxWidth: 240 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 8,
    minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  choiceText: { fontSize: 14, color: colors.textPrimary },
  spread: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'space-between' },
  quantities: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quantity: { flexBasis: '47%', flexGrow: 1, gap: 3 },
  grow: { flex: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  heading: { fontWeight: '600' },
  muted: { color: colors.textMuted },
  status: { fontSize: 13, fontWeight: '500' },
  empty: { padding: spacing.xl, textAlign: 'center', color: colors.textMuted },
  warning: { color: colors.warning },
  error: { color: colors.danger },
});
