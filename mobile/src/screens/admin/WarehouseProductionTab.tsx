import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { Button, Card, Field } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { qty, usePreparedIngredients, type PreparedIngredient, type WarehouseLocation } from '@/services/api/warehouse';
import {
  productionRegisterUrl, useProductionBatch, useProductionJournalPage, useProductionMutations, type ProductionBatch, type ProductionJournalRow,
} from '@/services/api/warehouseProduction';
import { unitLabel } from '@/services/api/warehouseUnits';
import { useAuth } from '@/store/auth';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';
import { warehouseLocalTime, warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { balanceMoney } from '@/utils/warehouseBalance';
import { formatDocumentListDate } from './WarehouseDocumentRegister';
import { ChoiceFilter } from './FilterDropdown';
import { surfaceStyles, useTableRoom } from './reportSurface';
import { WarehouseColumnButton, visibleWarehouseColumns } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import { WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';

type Editor = { kind: 'choose' } | { kind: 'produce'; item: PreparedIngredient } | { kind: 'batch'; id: string };
type Props = { warehouseId?: string; locations: WarehouseLocation[]; warehouseFilter?: React.ReactNode };
const PAGE_SIZE = 50;
type ProductionColumn = 'date' | 'warehouse' | 'products' | 'quantity' | 'amount' | 'employee' | 'comment' | 'status';
const STATUSES = [{ value: 'posted', label: 'Проведена' }, { value: 'reversed', label: 'Сторнирована' }];
const COLUMNS: Record<ProductionColumn, { title: string; numeric?: boolean; width: number; show: (batch: ProductionJournalRow) => string }> = {
  date: { title: 'Дата', width: 150, show: (batch) => formatDocumentListDate(batch.producedAt) },
  warehouse: { title: 'Склад', width: 130, show: (batch) => batch.warehouseName ?? '—' },
  products: { title: 'Тех. карты и полуфабрикаты', width: 210, show: (batch) => batch.ingredientName },
  quantity: { title: 'Кол-во', width: 110, numeric: true, show: (batch) => qty(batch.actualQuantity, unitLabel(batch.unit)) },
  amount: { title: 'Сумма', width: 110, numeric: true, show: (batch) => batch.totalCost == null ? '—' : balanceMoney(batch.totalCost) },
  employee: { title: 'Сотрудник', width: 140, show: (batch) => batch.actorName ?? '—' },
  comment: { title: 'Комментарий', width: 150, show: (batch) => batch.comment ?? '—' },
  status: { title: 'Статус', width: 120, show: (batch) => batch.reversedAt ? 'Сторнирована' : 'Проведена' },
};

/** Port of PWA ProductionList: count, columns, export, period and «Добавить» in the header; filters and rows on one sheet. */
export function WarehouseProductionTab({ warehouseId, locations, warehouseFilter }: Props) {
  const { can, canAction } = usePermissions();
  const canProduce = canAction('warehouseProduce');
  const costs = canAction('warehouseCosts');
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const phone = width < 640;
  const defaultWarehouse = locations.find((item) => item.isDefault)?.id ?? locations[0]?.id;
  // PWA: a new batch is made at the filtered warehouse, or at the main one.
  const producingWarehouse = warehouseId ?? defaultWarehouse;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [savedColumns, saveColumns] = useColumnPreference<ProductionColumn>('warehouse-production', []);
  const period = useWarehouseListPeriod('all', 'Период', () => setPage(1));
  const filters = { warehouseId, search: search.trim().slice(0, 160) || undefined,
    from: period.range.dateFrom, to: period.range.dateTo, status: status || undefined, sort };
  const query = useProductionJournalPage({ ...filters, page, pageSize: PAGE_SIZE });
  const rows = query.data?.rows ?? [];
  const totalRows = query.data?.totalRows ?? 0;
  const currentPage = query.data?.page ?? 1;
  const lastPage = Math.ceil(totalRows / PAGE_SIZE);
  const close = () => setEditor(null);
  const openBatch = (id: string) => setEditor({ kind: 'batch', id });
  const emptyLabel = search || status || period.active || warehouseId ? 'По выбранным условиям производств нет.' : 'Производств пока нет.';
  const available = (Object.keys(COLUMNS) as ProductionColumn[]).filter((key) => costs || key !== 'amount');
  const defaults = available.filter((key) => key !== 'comment' && key !== 'status');
  const selected = visibleWarehouseColumns(savedColumns, defaults, available);
  const tableWidth = selected.reduce((sum, key) => sum + COLUMNS[key].width, 0);
  const { stretch, onLayout } = useTableRoom(tableWidth);
  const columnWidth = (key: ProductionColumn) => COLUMNS[key].width + stretch * COLUMNS[key].width / tableWidth;
  const update = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1); };
  const toggleSort = () => update(setSort)(sort === 'asc' ? 'desc' : 'asc');
  const name = (batch: ProductionJournalRow) => <FastPressable accessibilityRole="button" onPress={() => openBatch(batch.id)} style={styles.nameButton}>
    <Text style={styles.link}>{batch.ingredientName}{batch.batchNumber ? <Text style={styles.number}>{'  № ' + batch.batchNumber}</Text> : null}</Text>
  </FastPressable>;
  const cell = (key: ProductionColumn, batch: ProductionJournalRow) => key === 'products' ? name(batch)
    : key === 'date' ? <FastPressable accessibilityRole="button" onPress={() => openBatch(batch.id)}><Text style={wide ? surfaceStyles.cell : styles.text}>{COLUMNS.date.show(batch)}</Text></FastPressable>
      : <Text style={[wide ? surfaceStyles.cell : styles.text, wide && COLUMNS[key].numeric && styles.numeric]} translate={key === 'status'}>{COLUMNS[key].show(batch)}</Text>;

  return <View>
    <WorkspaceHeaderCount count={query.isSuccess ? totalRows : undefined} />
    <WorkspaceHeaderActions>
      <WarehouseColumnButton columns={selected} available={available} resetColumns={defaults} label={(key) => COLUMNS[key].title}
        onChange={(next) => saveColumns(next.join(',') === defaults.join(',') ? [] : next)} />
      {can('actions.exportReports') ? <WarehouseWorkbook iconOnly url={productionRegisterUrl(filters, selected)}
        filename="Производства.xlsx" disabled={!totalRows} /> : null}
      {period.filter}
      {canProduce ? <Button title="Добавить" size="md" disabled={!producingWarehouse} onPress={() => setEditor({ kind: 'choose' })} /> : null}
    </WorkspaceHeaderActions>
    <View style={surfaceStyles.surface} onLayout={onLayout}>
      <View style={[surfaceStyles.toolbar, phone && surfaceStyles.toolbarPhone]}>
        {warehouseFilter}
        <ChoiceFilter label="Статус производства" value={status} onChange={update(setStatus)} options={STATUSES} />
        <WorkspaceSearch label="Поиск производства" value={search} maxLength={160} onChange={update(setSearch)} />
      </View>
      {query.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {query.isError ? <View style={styles.message}><ProductionError message={apiError(query.error)} retry={() => void query.refetch()} /></View> : null}
      {query.isSuccess && !rows.length ? <Text style={styles.empty} translate>{emptyLabel}</Text> : null}
      {rows.length && wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
        <View>
          <View style={surfaceStyles.row}>
            {selected.map((key) => key === 'date'
              ? <FastPressable key={key} accessibilityRole="button" style={[styles.cell, { width: columnWidth(key) }]} onPress={toggleSort}>
                <Text style={surfaceStyles.head}>Дата {sort === 'asc' ? '↑' : '↓'}</Text></FastPressable>
              : <Text key={key} style={[styles.cell, surfaceStyles.head, { width: columnWidth(key) }, COLUMNS[key].numeric && styles.numeric]} translate>{COLUMNS[key].title}</Text>)}
          </View>
          {rows.map((batch) => <View key={batch.id} style={surfaceStyles.row}>
            {selected.map((key) => <View key={key} style={[styles.cell, { width: columnWidth(key) }]}>{cell(key, batch)}</View>)}
          </View>)}
        </View>
      </ScrollView> : rows.length ? <>
        <FastPressable accessibilityRole="button" style={styles.sortButton} onPress={toggleSort}>
          <Text style={styles.link} translate>{sort === 'asc' ? 'Сначала старые' : 'Сначала новые'}</Text>
        </FastPressable>
        {rows.map((batch) => <View key={batch.id} style={styles.card}>
          {selected.includes('products') ? name(batch) : null}
          <View style={styles.values}>
            {selected.filter((key) => key !== 'products').map((key) => <View key={key} style={styles.metric}>
              <Text style={styles.metricLabel} translate>{COLUMNS[key].title}</Text>
              {cell(key, batch)}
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
    {editor?.kind === 'choose' ? <ChoosePreparation warehouseId={producingWarehouse} onClose={close}
      onChoose={(item) => setEditor({ kind: 'produce', item })} /> : null}
    {editor?.kind === 'produce' ? <PreparationBatchSheet item={editor.item} warehouseId={producingWarehouse} fixedWarehouse locations={locations}
      onClose={close} onBatch={openBatch} onProduced={openBatch} /> : null}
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

  const print = batch ? <WarehouseToolButton icon="adminPrinter" label="Печать"
    onPress={() => { setError(''); void printBatch(batch, location, showCosts).catch((failure) => setError(apiError(failure))); }} /> : null;
  return <WarehouseWorkspace title={batch ? `Производство · ${batch.ingredientName}` : 'Производственная партия'} onClose={close} headerActions={print}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
      {query.isError ? <ProductionError message={apiError(query.error)} retry={() => void query.refetch()} /> : null}
      {batch ? <>
        <Card style={styles.stack}>
          {batch.reversedAt ? <Text style={styles.warning}>{`Проведение отменено: ${batch.reverseReason ?? '—'}`}</Text> : null}
          {batch.reversalBlockedReason ? <Text style={styles.blocked}>{batch.reversalBlockedReason}</Text> : null}
          {canReverse && !batch.reversedAt ? confirm ? <>
            <Field label="Причина отмены проведения производства" value={reason} onChangeText={setReason}
              maxLength={1000} multiline editable={!reverse.isPending} />
            <View style={styles.actions}>
              <Button title="Отменить проведение" variant="danger" size="md" disabled={!reason.trim()}
                loading={reverse.isPending} onPress={() => void reverseBatch()} />
              <Button title="Назад" variant="secondary" size="md" disabled={reverse.isPending} onPress={close} />
            </View>
          </> : <View style={styles.actions}><Button title="Отменить проведение" variant="secondary" size="md" disabled={!!batch.reversalBlockedReason}
            onPress={() => { setError(''); setConfirm(true); }} /></View> : null}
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
  loading: { padding: spacing.lg },
  message: { padding: spacing.md },
  cell: { paddingHorizontal: 10, paddingVertical: 8 },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  nameButton: { minHeight: 28, justifyContent: 'center' },
  link: { color: colors.primary, fontSize: 15 },
  number: { color: colors.textMuted, fontSize: 12 },
  text: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  metricLabel: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  sortButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md },
  card: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  values: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  metric: { width: '50%', paddingRight: 12 },
  pagination: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md },
  content: { gap: spacing.md, padding: spacing.md },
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
  empty: { padding: spacing.xl, textAlign: 'center', color: colors.textMuted },
  warning: { color: colors.warning },
  error: { color: colors.danger },
});
