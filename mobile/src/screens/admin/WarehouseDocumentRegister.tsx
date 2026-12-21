import React, { Fragment, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import {
  stockDocumentRegisterWorkbook, useRemoveWriteoff, useRestoreWriteoff, useStockDocument, useStockDocuments, useWriteoffOptions,
  type StockDocument,
} from '@/services/api/stockDocuments';
import { qty, type WarehouseLocation } from '@/services/api/warehouse';
import { useNotifications } from '@/store/notifications';
import { colors, spacing, useThemeColors } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { documentDisplayStatus, documentOperationDate, formatVariance, inventoryPostedVariance, STOCK_DOCUMENT_STATUS } from '@/utils/warehouseDocumentForm';
import { useT } from '@/lib/i18n';
import { warehouseLocalTime, warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { writeoffPostedTotals } from '@/utils/warehouseWriteoffForm';
import type { ReportPeriodPreset } from './ReportPeriodFilter';
import { WarehouseColumnButton, WarehouseFilters, visibleWarehouseColumns, type WarehouseVisibilityFilter } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { WarehouseConfirmDialog, WarehouseReasonBadge, WarehouseRowIconButton, WarehouseRowMenu, WarehouseStatusChip, type WarehouseRowAction } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { noWriteoffReason, useWriteoffReasonOptions, writeoffReasonLabel } from './WarehouseWriteoffReasonField';

const PAGE_SIZE = 25;
const registerColumnLabels = {
  amountWithVat: 'Сумма с НДС', amountWithoutVat: 'Сумма без НДС', date: 'Дата', products: 'Товары', note: 'Комментарий', amount: 'Сумма', employee: 'Сотрудник',
  warehouses: 'Склад', categories: 'Категории', reason: 'Причина',
};
type RegisterColumn = keyof typeof registerColumnLabels;
const transferColumns: RegisterColumn[] = ['date', 'products', 'note', 'amountWithVat', 'amountWithoutVat', 'amount', 'employee', 'warehouses'];
const writeoffColumns: RegisterColumn[] = ['date', 'warehouses', 'products', 'amount', 'employee', 'reason', 'categories', 'note'];
const columnWidths: Record<RegisterColumn, number> = { amountWithVat: 130, amountWithoutVat: 130, date: 150, products: 210, note: 160, amount: 110, employee: 140, warehouses: 160, categories: 150, reason: 160 };
const writeoffProductKey = ({ kind, sourceId }: { kind: 'ingredient' | 'dish'; sourceId: string }) => `${kind}:${sourceId}`;
const products = (document: StockDocument) => document.productNames?.length
  ? document.productNames.join(', ') + (document.itemsCount > document.productNames.length ? '…' : '')
  : document.itemsCount ? document.itemsCount + ' позиций' : 'Без продуктов';
const documentEmployee = (document: StockDocument) => document.postedByName ?? document.createdByName;
const mode = (document: StockDocument) => document.mode === 'full' ? 'Полная' : 'Частичная';
const sign = (amount: number) => amount > 0 ? '+' : amount < 0 ? '−' : '';

function parseDocumentAmount(value: string) {
  const parsed = Number(value.trim().replace(',', '.'));
  return value.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** «12 ноября, 14:05»; the year appears only outside the current Bishkek year. */
export function formatDocumentListDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  const includeYear = warehouseLocalTime(date).date.slice(0, 4) !== warehouseLocalTime().date.slice(0, 4);
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', ...(includeYear ? { year: 'numeric' } : {}), timeZone: 'Asia/Bishkek',
  }) + ', ' + warehouseLocalTime(date).time;
}

export interface DocumentRegisterScope {
  warehouseId?: string;
  locations: WarehouseLocation[];
  warehouseFilter?: ReactNode;
  onResetWarehouse?: () => void;
}

export type RegisterPreset = { reason?: string; period?: { preset: ReportPeriodPreset; dateFrom?: string; dateTo?: string } };

export function WarehouseDocumentRegister({
  kind, warehouseId, locations, warehouseFilter, onResetWarehouse, showCost, canCreate, onCreate, onOpen, onCopy, preset,
}: DocumentRegisterScope & {
  kind: 'inventory' | 'transfer' | 'writeoff'; showCost: boolean; canCreate: boolean;
  onCreate?: () => void; onOpen: (id: string) => void;
  onCopy?: (id: string) => void;
  /** Conditions handed over from the write-off reasons page. */
  preset?: RegisterPreset;
  /** @deprecated Export follows the exportReports permission, as in the PWA. */
  canExport?: boolean;
}) {
  const inventory = kind === 'inventory';
  const transfer = kind === 'transfer';
  const writeoff = kind === 'writeoff';
  const { can, canAction } = usePermissions();
  const canApprove = canAction('warehouseApprove');
  const notify = useNotifications((state) => state.push);
  const t = useT();
  const { width } = useWindowDimensions();
  const palette = useThemeColors();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [reasons, setReasons] = useState<string[]>(preset?.reason ? [preset.reason] : []);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<string[]>(warehouseId && !inventory ? [warehouseId] : []);
  const [employee, setEmployee] = useState('');
  const [comment, setComment] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [removing, setRemoving] = useState<StockDocument | null>(null);
  const [restoring, setRestoring] = useState<StockDocument | null>(null);
  const resetPage = () => { setPage(1); setExpanded(null); };
  const defaultPeriod: ReportPeriodPreset = transfer ? 'month' : 'all';
  const period = useWarehouseListPeriod(defaultPeriod, 'Период', resetPage, preset?.period
    ? { preset: preset.period.preset, from: preset.period.dateFrom, to: preset.period.dateTo } : undefined);
  useEffect(() => { if (!inventory) setWarehouses(warehouseId ? [warehouseId] : []); resetPage(); }, [warehouseId, inventory]);
  const remove = useRemoveWriteoff();
  const restore = useRestoreWriteoff();
  const reasonOptions = useWriteoffReasonOptions(writeoff, true);
  const writeoffOptions = useWriteoffOptions(writeoff);
  const query = useStockDocuments(kind, inventory ? warehouseId : undefined, search, true, writeoff);
  const costs = showCost;
  const available = (transfer ? transferColumns : writeoffColumns).filter((key) => costs || !key.startsWith('amount'));
  const defaultColumns = available.filter((key) => key !== 'categories' && key !== 'note');
  const [savedColumns, saveColumns] = useColumnPreference<RegisterColumn>(transfer ? 'warehouse-transfers' : 'warehouse-writeoffs', []);
  const selectedColumns = visibleWarehouseColumns(savedColumns, defaultColumns, available);
  const columnLabel = (key: RegisterColumn) => transfer && key === 'amount' ? 'Учётная сумма' : transfer && key === 'products' ? 'Наименование'
    : transfer && key === 'warehouses' ? 'Склады' : registerColumnLabels[key];
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  const warehouseName = (document: StockDocument) => (names.get(document.warehouseId) ?? 'Склад')
    + (document.destinationWarehouseId ? ' → ' + (names.get(document.destinationWarehouseId) ?? 'Склад') : '');
  const categoryOptions = [...new Set([...categories, ...(query.data ?? []).flatMap((document) => document.categories ?? [])])]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((value) => ({ value, label: value, translate: false }));
  const productNames = new Map<string, string>();
  for (const document of query.data ?? []) for (const product of document.writeoffProducts ?? []) productNames.set(writeoffProductKey(product), product.name);
  for (const product of writeoffOptions.data?.ingredients ?? []) productNames.set(writeoffProductKey({ kind: 'ingredient', sourceId: product.id }), product.name);
  for (const product of writeoffOptions.data?.dishes ?? []) productNames.set(writeoffProductKey({ kind: 'dish', sourceId: product.id }), product.name);
  const productOptions = [...productNames].map(([value, label]) => ({ value, label, translate: false })).sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  const employees = !inventory ? [...new Set((query.data ?? []).map(documentEmployee).filter((name): name is string => !!name))]
    .sort((a, b) => a.localeCompare(b, 'ru')) : [];
  const commentText = inventory ? '' : comment.trim().toLocaleLowerCase('ru');
  const min = !inventory && costs ? parseDocumentAmount(minAmount) : null;
  const max = !inventory && costs ? parseDocumentAmount(maxAmount) : null;
  const selectedProductSet = new Set(selectedProducts);
  // PWA: transfers filter by the VAT-inclusive amount, write-offs by the value.
  const filterAmount = (document: StockDocument) => transfer ? document.amountWithVat ?? null
    : document.varianceValue == null ? null : Math.abs(document.varianceValue);
  const vatAmount = (document: StockDocument, key: 'amountWithVat' | 'amountWithoutVat') => document[key] == null
    ? document.postedAt ? 'Требует сверки' : '—' : balanceMoney(document[key]!);
  const rows = (query.data ?? []).filter((document) =>
    (!status || documentDisplayStatus(document) === status)
    && (!reasons.length || reasons.includes(document.writeoffReasonId ?? document.reason ?? noWriteoffReason))
    && (!selectedProductSet.size || !!document.writeoffProducts?.some((product) => selectedProductSet.has(writeoffProductKey(product))))
    && (inventory || !employee || documentEmployee(document) === employee)
    && (!commentText || !!document.note?.toLocaleLowerCase('ru').includes(commentText))
    && (min == null || (filterAmount(document) != null && filterAmount(document)! >= min))
    && (max == null || (filterAmount(document) != null && filterAmount(document)! <= max))
    && (inventory || !warehouses.length || warehouses.includes(document.warehouseId) || warehouses.includes(document.destinationWarehouseId ?? ''))
    && (!categories.length || !!document.categories?.some((category) => categories.includes(category)))
    && period.includes(documentOperationDate(document)),
  ).sort((a, b) => (Date.parse(documentOperationDate(a)) - Date.parse(documentOperationDate(b))) * (ascending ? 1 : -1));
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  const currentPage = Math.min(Math.max(1, page), Math.max(1, pages));
  const visible = inventory ? rows : rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const filtered = !!(search || status || employee || commentText || min != null || max != null || selectedProducts.length || reasons.length
    || categories.length || period.active || warehouseId || warehouses.length);
  const amount = (document: StockDocument) => document.varianceValue == null ? '—'
    : inventory ? sign(document.varianceValue) + balanceMoney(Math.abs(document.varianceValue)) : balanceMoney(Math.abs(document.varianceValue));
  const countTime = (document: StockDocument) => document.countedAt ?? document.postedAt;
  const postedTotals = writeoffPostedTotals(rows);
  const statuses = inventory ? ['draft', 'submitted', 'posted', 'reopened', 'reversed'] as const
    : ['draft', 'submitted', 'posted', 'reversed', ...(writeoff ? ['deleted'] as const : [])] as const;
  const filter = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); resetPage(); };
  function reset() {
    setSearch(''); setStatus(''); setReasons([]); setCategories([]); setSelectedProducts([]); setEmployee(''); setComment('');
    setMinAmount(''); setMaxAmount(''); setWarehouses([]); period.reset(); resetPage(); onResetWarehouse?.();
  }
  const exportable = !inventory && can('actions.exportReports');
  const workbook = !inventory ? stockDocumentRegisterWorkbook(transfer ? 'transfer' : 'writeoff', rows.map(({ id }) => id), selectedColumns) : null;

  function menu(document: StockDocument): WarehouseRowAction[] {
    if (!writeoff) return [];
    const canManage = document.status === 'draft' || document.status === 'submitted' ? canCreate : canApprove;
    if (document.deletedAt) return canManage ? [{ label: 'Восстановить', onAction: () => { restore.reset(); setRestoring(document); } }] : [];
    return [
      ...(canCreate && onCopy ? [{ label: 'Копировать', onAction: () => onCopy(document.id) }] : []),
      ...(canManage ? [{ label: 'Удалить', danger: true, onAction: () => { remove.reset(); setRemoving(document); } }] : []),
    ];
  }
  const rowMenu = (document: StockDocument) => <WarehouseRowMenu label={`списание от ${formatDocumentListDate(documentOperationDate(document))}`}
    actions={menu(document)} />;
  const statusChip = (document: StockDocument) => {
    const state = documentDisplayStatus(document);
    return <WarehouseStatusChip status={state}>{STOCK_DOCUMENT_STATUS[state]}</WarehouseStatusChip>;
  };
  const editable = (document: StockDocument) => !document.deletedAt && (document.status === 'draft' || (writeoff && document.status === 'posted' && canCreate && canApprove));

  const filters: WarehouseVisibilityFilter[] = [
    { key: 'period', label: 'Период', defaultVisible: true, control: period.filter, clear: period.changed ? period.reset : undefined },
    { key: 'warehouse', label: transfer ? 'Склады' : 'Склад', defaultVisible: true,
      clear: (inventory ? warehouseId : warehouses.length) ? () => { setWarehouses([]); onResetWarehouse?.(); resetPage(); } : undefined,
      control: inventory ? warehouseFilter : <WarehouseMultiSelect label={transfer ? 'Склады' : 'Склад'} value={warehouses} style={styles.filter}
        options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))} onChange={filter(setWarehouses)} /> },
    { key: 'status', label: 'Статус документа', clear: status ? () => filter(setStatus)('') : undefined,
      control: <Select title="Статус документа" value={status} style={styles.filter} onChange={filter(setStatus)}
        options={[{ value: '', label: 'Все статусы' }, ...statuses.map((value) => ({ value, label: STOCK_DOCUMENT_STATUS[value] }))]} /> },
    ...(writeoff ? [
      { key: 'reason', label: 'Причина', defaultVisible: true, clear: reasons.length ? () => filter(setReasons)([]) : undefined,
        control: <WarehouseMultiSelect label="Причина" value={reasons} style={styles.filter} onChange={filter(setReasons)}
          options={[{ value: noWriteoffReason, label: 'Без причины' }, ...reasonOptions.options]} /> },
      { key: 'category', label: 'Категории', clear: categories.length ? () => filter(setCategories)([]) : undefined,
        control: <WarehouseMultiSelect label="Категории" value={categories} options={categoryOptions} style={styles.filter} onChange={filter(setCategories)} /> },
      { key: 'products', label: 'Товары', clear: selectedProducts.length ? () => filter(setSelectedProducts)([]) : undefined,
        control: <WarehouseMultiSelect label="Товары" value={selectedProducts} options={productOptions} style={styles.filter} onChange={filter(setSelectedProducts)} /> },
    ] : []),
    ...(!inventory ? [
      { key: 'employee', label: 'Сотрудник', clear: employee ? () => filter(setEmployee)('') : undefined,
        control: <Select title="Сотрудник" value={employee} style={styles.filter} onChange={filter(setEmployee)}
          options={[{ value: '', label: 'Все сотрудники' }, ...employees.map((name) => ({ value: name, label: name, translate: false }))]} /> },
      { key: 'comment', label: 'Комментарий', clear: commentText ? () => filter(setComment)('') : undefined,
        control: <TextInput accessibilityLabel="Комментарий" placeholder="Комментарий" value={comment} maxLength={200}
          onChangeText={filter(setComment)} style={[styles.input, styles.commentInput]} /> },
    ] : []),
    ...(!inventory && costs ? [
      { key: 'amount', label: 'Сумма', clear: min != null || max != null ? () => { setMinAmount(''); setMaxAmount(''); resetPage(); } : undefined,
        control: <View style={styles.wrap}>
          <TextInput accessibilityLabel="Сумма от" placeholder="Сумма от" keyboardType="decimal-pad" value={minAmount}
            onChangeText={filter(setMinAmount)} style={[styles.input, styles.amountInput]} />
          <TextInput accessibilityLabel="Сумма до" placeholder="Сумма до" keyboardType="decimal-pad" value={maxAmount}
            onChangeText={filter(setMaxAmount)} style={[styles.input, styles.amountInput]} />
        </View> },
    ] : []),
  ];

  const inventoryColumns = ['Склад', 'Проверка остатков на', 'Дата и время проведения', 'Тип', ...(costs ? ['Результат'] : []), 'Статус'];
  const registerCell = (key: RegisterColumn, document: StockDocument) => {
    const width = columnWidths[key];
    if (key === 'date') return <View key={key} style={[styles.cell, { width }]}>
      <FastPressable accessibilityRole="button" accessibilityState={writeoff ? { expanded: expanded === document.id } : undefined}
        style={styles.dateButton} onPress={() => writeoff ? setExpanded((last) => last === document.id ? null : document.id) : onOpen(document.id)}>
        {writeoff ? <Text style={styles.link}>{expanded === document.id ? '⌄' : '›'}</Text> : null}
        <Text style={styles.link}>{formatDocumentListDate(documentOperationDate(document))}</Text>
      </FastPressable>
      {document.status !== 'posted' || document.deletedAt ? statusChip(document) : null}
    </View>;
    if (key === 'products') return <FastPressable key={key} accessibilityRole="button" style={[styles.cell, { width }]} onPress={() => onOpen(document.id)}>
      <Text numberOfLines={2} style={styles.value}>{products(document)}</Text>
    </FastPressable>;
    if (key === 'amount') return <Text key={key} style={[styles.cell, styles.value, styles.numeric, { width }]}>{amount(document)}</Text>;
    if (key === 'amountWithVat' || key === 'amountWithoutVat') return <Text key={key} style={[styles.cell, styles.value, styles.numeric, { width }]}
      translate={vatAmount(document, key) === 'Требует сверки'}>{vatAmount(document, key)}</Text>;
    if (key === 'reason') return <View key={key} style={[styles.cell, { width }]}>
      <WarehouseReasonBadge id={document.writeoffReasonId ?? document.reason}>{writeoffReasonLabel(document)}</WarehouseReasonBadge>
    </View>;
    const value = key === 'note' ? document.note || '—' : key === 'employee' ? documentEmployee(document) ?? '—'
      : key === 'warehouses' ? warehouseName(document) : document.categories?.join(', ') || '—';
    return <Text key={key} numberOfLines={2} style={[styles.cell, styles.value, { width }]}>{value}</Text>;
  };
  const dateColumn = inventory ? 1 : selectedColumns.indexOf('date');
  const empty = <View style={styles.emptyBox}>
    <Text style={styles.emptyTitle} translate>{filtered ? 'Ничего не найдено' : inventory ? 'Здесь будут инвентаризации' : transfer ? 'Здесь будут перемещения' : 'Здесь будут списания'}</Text>
    <Text style={styles.muted} translate>{filtered ? 'Попробуйте изменить поиск или фильтры.' : inventory ? 'Добавьте инвентаризацию, чтобы сравнить фактические и расчётные остатки.' : 'Нажмите «Добавить», чтобы создать первый документ.'}</Text>
    {filtered ? <FastPressable accessibilityRole="button" style={styles.textAction} onPress={reset}><Text style={styles.link} translate>Сбросить фильтры</Text></FastPressable> : null}
  </View>;

  return <View style={styles.stack}>
    <View style={styles.header}>
      {inventory && query.isSuccess ? <Text style={styles.muted}>Всего: {rows.length}</Text> : <View />}
      <View style={styles.wrap}>
        {!inventory ? <WarehouseColumnButton columns={selectedColumns} available={available} resetColumns={defaultColumns} label={columnLabel}
          onChange={(next) => saveColumns(next.join(',') === defaultColumns.join(',') ? [] : next)} /> : null}
        {exportable && workbook ? <WarehouseWorkbook iconOnly label="Экспорт Excel" url={workbook.url} body={workbook.body}
          filename={workbook.filename} disabled={!rows.length} /> : null}
        {canCreate ? <Button title="Добавить" size="md" disabled={!onCreate} onPress={() => onCreate?.()} /> : null}
      </View>
    </View>
    <View style={[styles.surface, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.toolbar}>
        <WarehouseFilters view={kind} filters={filters} />
        <View style={styles.search}>
          <PwaIcon name="search" size={15} color={colors.textMuted} />
          <TextInput accessibilityLabel="Поиск документов" placeholder={inventory ? 'Быстрый поиск' : 'Поиск...'} value={search}
            onChangeText={filter(setSearch)} maxLength={200} style={styles.searchInput} />
        </View>
        {filtered ? <FastPressable style={styles.textAction} accessibilityRole="button" onPress={reset}>
          <Text style={styles.muted} translate>Сбросить всё</Text>
        </FastPressable> : null}
      </View>
      {query.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} />
        : query.isError && !query.data ? <View style={styles.toolbar}>
          <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
        </View> : !rows.length ? empty
        : width >= 768 ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
          <View>
            <View style={styles.tableRow}>
              {(inventory ? inventoryColumns : selectedColumns.map(columnLabel)).map((column, index) => {
                const columnWidth = inventory ? 150 : columnWidths[selectedColumns[index]];
                return index === dateColumn
                  ? <FastPressable key={column} accessibilityRole="button" style={[styles.cell, { width: columnWidth }]} onPress={() => filter(setAscending)(!ascending)}>
                    <Text style={styles.head}>{column} {ascending ? '↑' : '↓'}</Text>
                  </FastPressable>
                  : <Text key={column} style={[styles.cell, styles.head, { width: columnWidth }, ['Сумма', 'Результат'].includes(column) && styles.numeric]} translate>{column}</Text>;
              })}
              <View style={styles.actionsCell} />
            </View>
            {visible.map((document) => <Fragment key={document.id}>
              <View style={[styles.tableRow, document.deletedAt ? styles.deletedRow : null]}>
                {inventory ? <>
                  <FastPressable accessibilityRole="button" style={[styles.cell, { width: 150 }]} onPress={() => onOpen(document.id)}>
                    <Text style={styles.link}>{warehouseName(document)}</Text>
                  </FastPressable>
                  <Text style={[styles.cell, styles.value, { width: 150 }]}>{countTime(document) ? formatDocumentListDate(countTime(document)) : 'При проведении'}</Text>
                  <Text style={[styles.cell, styles.value, { width: 150 }]}>{formatDocumentListDate(document.postedAt)}</Text>
                  <Text style={[styles.cell, styles.value, { width: 150 }]} translate>{mode(document)}</Text>
                  {costs ? <Text style={[styles.cell, styles.value, styles.numeric, { width: 150 }]}>{amount(document)}</Text> : null}
                  <View style={[styles.cell, { width: 150 }]}>{statusChip(document)}</View>
                </> : selectedColumns.map((key) => registerCell(key, document))}
                <View style={[styles.actionsCell, styles.rowActions]}>
                  {document.deletedAt && dateColumn < 0 ? statusChip(document) : null}
                  {writeoff && dateColumn < 0 ? <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded === document.id }}
                    style={styles.textAction} onPress={() => setExpanded((last) => last === document.id ? null : document.id)}>
                    <Text style={styles.link} translate>Состав</Text></FastPressable> : null}
                  {editable(document) ? <WarehouseRowIconButton icon="edit" label="Редактировать документ" onPress={() => onOpen(document.id)} />
                    : <FastPressable accessibilityRole="button" style={styles.textAction} onPress={() => onOpen(document.id)}>
                      <Text style={styles.link} translate>{inventory ? 'Посмотреть' : 'Открыть'}</Text></FastPressable>}
                  {transfer && canCreate && onCopy ? <FastPressable accessibilityRole="button" style={styles.textAction} onPress={() => onCopy(document.id)}>
                    <Text style={styles.link} translate>Копировать</Text></FastPressable> : null}
                  {rowMenu(document)}
                </View>
              </View>
              {writeoff && expanded === document.id ? <View style={styles.details}><WriteoffRegisterDetails id={document.id} costs={costs} /></View> : null}
            </Fragment>)}
            {writeoff ? <View style={[styles.tableRow, styles.totalRow]}>
              {selectedColumns.map((column, index) => <Text key={column} style={[styles.cell, styles.strong, { width: columnWidths[column] }, column === 'amount' && styles.numeric]}>
                {column === 'amount' ? `${index === 0 ? 'Итого: ' : ''}${balanceMoney(postedTotals.amount)}${postedTotals.partial ? ' · неполная оценка' : ''}`
                  : index === 0 ? `Проведено: ${postedTotals.count}` : ''}
              </Text>)}
              <View style={styles.actionsCell} />
            </View> : null}
          </View>
        </ScrollView>
        : visible.map((document) => <View key={document.id} style={[styles.entry, document.deletedAt ? styles.deletedRow : null]}>
          <FastPressable accessibilityRole="button" style={styles.entryContent} onPress={() => onOpen(document.id)}>
            <View style={styles.spread}>
              <Text style={[styles.link, styles.entryTitle]}>{inventory ? warehouseName(document) : products(document)}</Text>
              {costs && (inventory || selectedColumns.includes('amount')) ? <Text style={styles.value}>{amount(document)}</Text> : null}
            </View>
            <Text style={styles.muted}>{inventory && !countTime(document) ? 'При проведении' : formatDocumentListDate(documentOperationDate(document))} · {inventory ? mode(document) : warehouseName(document)}</Text>
            {!inventory && selectedColumns.includes('note') && document.note ? <Text style={styles.secondary}>{document.note}</Text> : null}
            {costs && transfer ? (['amountWithVat', 'amountWithoutVat'] as const).filter((key) => selectedColumns.includes(key)).map((key) =>
              <Text key={key} style={styles.secondary}>{t(columnLabel(key))} {t(vatAmount(document, key))}</Text>) : null}
            {writeoff && selectedColumns.includes('reason') ? <WarehouseReasonBadge id={document.writeoffReasonId ?? document.reason}>{writeoffReasonLabel(document)}</WarehouseReasonBadge> : null}
            <View style={styles.spread}>
              {statusChip(document)}
              <Text style={styles.muted}>{inventory && document.postedAt && !document.reopenedAt ? 'Проведена ' + warehouseTimeDisplay(document.postedAt)
                : inventory ? document.createdByName ?? '' : documentEmployee(document) ?? '—'}</Text>
            </View>
          </FastPressable>
          {writeoff ? <View style={styles.spread}>
            <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded === document.id }} style={styles.textAction}
              onPress={() => setExpanded((last) => last === document.id ? null : document.id)}>
              <Text style={styles.link} translate>Позиции списания</Text>
            </FastPressable>
            {rowMenu(document)}
          </View> : transfer && canCreate && onCopy ? <FastPressable accessibilityRole="button" style={styles.textAction} onPress={() => onCopy(document.id)}>
            <Text style={styles.link} translate>Копировать</Text></FastPressable> : null}
          {writeoff && expanded === document.id ? <View style={styles.details}><WriteoffRegisterDetails id={document.id} costs={costs} /></View> : null}
        </View>)}
      {rows.length > 0 || !inventory ? <View style={[styles.footer, styles.wrap]}>
        {!inventory ? <>
          <PageButton label="Первая страница" caption="«" disabled={currentPage <= 1} onPress={() => setPage(1)} />
          <PageButton label="Предыдущая страница" caption="‹" disabled={currentPage <= 1} onPress={() => setPage(currentPage - 1)} />
          <Text style={styles.muted}>Страница {pages ? currentPage : 0} из {pages}</Text>
          <PageButton label="Следующая страница" caption="›" disabled={!pages || currentPage >= pages} onPress={() => setPage(currentPage + 1)} />
          <PageButton label="Последняя страница" caption="»" disabled={!pages || currentPage >= pages} onPress={() => setPage(pages)} />
          <Text style={styles.muted}>{rows.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(currentPage * PAGE_SIZE, rows.length)} из {rows.length}</Text>
        </> : <Text style={styles.muted}>Всего: {rows.length}</Text>}
        {transfer && costs && rows.length > 0 ? <Text style={styles.muted}>{t('Сумма с НДС')} {rows.some((document) => document.amountWithVat == null)
          ? t('Требует сверки') : balanceMoney(rows.reduce((sum, document) => sum + document.amountWithVat!, 0))}</Text> : null}
        {inventory && costs && rows.length > 0 ? <Text style={styles.muted}>{t('Результат проведённых')}: {formatVariance(inventoryPostedVariance(rows), balanceMoney)}</Text> : null}
        {writeoff && costs && rows.length > 0 && width < 768 ? <Text style={styles.muted}>Итого по проведённым {balanceMoney(postedTotals.amount)}{postedTotals.partial ? ' · неполная оценка' : ''}</Text> : null}
      </View> : null}
    </View>
    {removing ? <WarehouseConfirmDialog title="Удалить списание?" pending={remove.isPending} error={remove.error}
      onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing, { onSuccess: () => {
        if (expanded === removing.id) setExpanded(null);
        setRemoving(null);
        notify({ message: 'Списание удалено', type: 'danger', at: new Date().toISOString() });
      } })}>
      {removing.status === 'posted'
        ? 'Позиции вернутся на склад. Документ останется в списке со статусом «Удалено», его можно восстановить.'
        : 'Документ останется в списке со статусом «Удалено», его можно восстановить.'}
    </WarehouseConfirmDialog> : null}
    {restoring ? <WarehouseConfirmDialog title="Восстановить списание?" confirmLabel="Восстановить" pendingLabel="Восстановить" danger={false}
      pending={restore.isPending} error={restore.error} onClose={() => setRestoring(null)}
      onConfirm={() => restore.mutate(restoring, { onSuccess: (saved) => {
        notify({ message: saved.status === 'posted' ? 'Списание восстановлено, остатки обновлены.'
          : saved.status === 'reversed' ? 'Документ восстановлен со статусом «Сторнирован».' : 'Документ восстановлен.', type: 'success', at: new Date().toISOString() });
        setRestoring(null);
      } })}>
      Документ вернётся в работу. Если удаление отменило складское проведение, позиции снова будут списаны.
    </WarehouseConfirmDialog> : null}
  </View>;
}

function WriteoffRegisterDetails({ id, costs }: { id: string; costs: boolean }) {
  const query = useStockDocument(id);
  const document = query.data;
  const lines = document?.sourceLines?.map((line) => ({ id: line.sourceLineId, name: line.name, details: line.details,
    quantity: line.quantity as number | null, unit: line.packageName ?? line.unit, cost: line.total }))
    ?? (document?.items ?? []).map((line) => ({ id: line.ingredientId, name: line.name, details: undefined as string | undefined,
      quantity: line.quantity, unit: line.unit, cost: line.value }));
  if (query.isPending) return <ActivityIndicator color={colors.primary} />;
  if (query.isError) return <View style={styles.wrap}>
    <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
    <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
  </View>;
  if (!lines.length) return <Text style={styles.muted} translate>Нет данных</Text>;
  return <View>
    <View style={styles.detailRow}>
      <Text style={[styles.head, styles.detailName]} translate>Наименование</Text>
      <Text style={[styles.head, styles.detailName]} translate>Детали</Text>
      <Text style={[styles.head, styles.detailNumber]} translate>Количество</Text>
      {costs ? <Text style={[styles.head, styles.detailNumber]} translate>Сумма</Text> : null}
    </View>
    {lines.map((line) => <View key={line.id} style={styles.detailRow}>
      <Text style={[styles.value, styles.detailName]}>{line.name}</Text>
      <Text style={[styles.value, styles.detailName]}>{line.details || '—'}</Text>
      <Text style={[styles.value, styles.detailNumber]}>{line.quantity == null ? '—' : qty(line.quantity, line.unit)}</Text>
      {costs ? <Text style={[styles.value, styles.detailNumber]}>{line.cost == null ? '—' : balanceMoney(Math.abs(line.cost))}</Text> : null}
    </View>)}
  </View>;
}

function PageButton({ label, caption, disabled, onPress }: { label: string; caption: string; disabled: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={[styles.pageButton, disabled && { opacity: 0.35 }]}><Text>{caption}</Text></FastPressable>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  surface: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  filter: { height: 36, borderRadius: 6, paddingHorizontal: 9 },
  input: { height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, fontSize: 14, color: colors.textPrimary, backgroundColor: colors.card },
  commentInput: { width: 160 },
  amountInput: { width: 112 },
  search: { flexGrow: 1, minWidth: 180, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 4 },
  loading: { padding: spacing.lg },
  entry: { gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  entryContent: { gap: 8 },
  entryTitle: { flexShrink: 1, fontWeight: '500' },
  deletedRow: { backgroundColor: 'rgba(220,38,38,0.06)' },
  link: { color: colors.primary, fontSize: 14 },
  value: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  muted: { color: colors.textMuted, fontSize: 12 },
  secondary: { color: colors.textSecondary, fontSize: 12 },
  head: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  totalRow: { borderTopWidth: 1 },
  cell: { paddingHorizontal: 10, paddingVertical: 10, gap: 4 },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  dateButton: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionsCell: { width: 200 },
  rowActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingHorizontal: 8 },
  details: { padding: 12, backgroundColor: colors.background },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  detailName: { flex: 1 },
  detailNumber: { width: 96, textAlign: 'right' },
  emptyBox: { alignItems: 'center', gap: 6, padding: spacing.lg },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  textAction: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  footer: { paddingHorizontal: 12, paddingVertical: 7, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  pageButton: { minHeight: 32, minWidth: 24, alignItems: 'center', justifyContent: 'center' },
});
