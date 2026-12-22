import { useColumnPreference } from '@/hooks/useColumnPreference';
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button, Card } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import {
  purchaseNumber, purchaseWorkbookUrl, useIngredients, usePurchase, usePurchases, useWarehouseSuppliers,
  type Purchase, type PurchaseListFilter, type WarehouseLocation,
} from '@/services/api/warehouse';
import { purchasePaymentLabels, type PurchasePaymentStatus } from '@/services/api/warehousePurchasing';
import { colors, spacing } from '@/theme';
import { balanceMoney, balanceQuantity } from '@/utils/warehouseBalance';
import { formatDocumentListDate } from './WarehouseDocumentRegister';
import { PurchaseEditor } from './WarehousePurchaseEditor';
import { ChoiceFilter, MultiChoiceFilter } from './FilterDropdown';
import { WarehouseColumnButton, visibleWarehouseColumns } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import { WarehousePaymentChip, WarehouseRowIconButton, WarehouseRowMenu, WarehouseStatusChip, WarehouseTextTool, WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { printWarehouseTable } from './warehouseMovementPrint';

const PAGE_SIZE = 100;
/** PWA keeps the hidden import banner in sessionStorage: here it stays hidden until the app restarts. */
let importBannerHidden = false;
const supplyColumns = {
  number: { label: '№', width: 70 },
  date: { label: 'Дата', width: 150 },
  supplier: { label: 'Поставщик', width: 140 },
  warehouse: { label: 'Склад', width: 120 },
  fundingAccounts: { label: 'Счёт', width: 130 },
  products: { label: 'Товары', width: 170 },
  note: { label: 'Комментарий', width: 140 },
  status: { label: 'Статус документа', width: 115 },
  totalAmount: { label: 'Сумма', width: 110 },
  paymentStatus: { label: 'Статус', width: 130 },
  paidAmount: { label: 'Оплачено', width: 110 },
  debtAmount: { label: 'Задолженность', width: 125 },
};
type Column = keyof typeof supplyColumns;
const allColumns = Object.keys(supplyColumns) as Column[];
const defaultColumns: Column[] = ['number', 'date', 'supplier', 'warehouse', 'fundingAccounts', 'products', 'note', 'paymentStatus', 'totalAmount', 'debtAmount'];
const registerPaymentLabels: Record<PurchasePaymentStatus, string> = { ...purchasePaymentLabels, unpaid: 'Неоплаченная', paid: 'Оплаченная' };
const moneyColumns: Column[] = ['totalAmount', 'paidAmount', 'debtAmount'];
const states = [
  { value: '', label: 'Все статусы' }, { value: 'draft', label: 'Черновики' },
  { value: 'completed', label: 'Проведённые' }, { value: 'cancelled', label: 'Отменённые' },
];
const paymentStates = [{ value: '', label: 'Любая оплата' },
  ...Object.entries(purchasePaymentLabels).map(([value, label]) => ({ value, label }))];
const purchaseStatus = (status: string) => status === 'draft' ? 'Черновик' : status === 'completed' ? 'Проведена' : 'Отменена';
const uniqueOptions = (values: (string | null | undefined)[]) => [...new Set(values.filter((value): value is string => !!value))]
  .sort((a, b) => a.localeCompare(b, 'ru')).map((value) => ({ value, label: value, translate: false }));
type Opened = { id: string | null; correcting?: boolean; importInvoice?: boolean; payment?: boolean };

export function WarehouseSuppliesTab({ warehouseId, warehouseFilter, defaultWarehouse, locationName, onResetWarehouse, initialPurchaseId, initialImport }: {
  warehouseId?: string; warehouseFilter?: ReactNode; defaultWarehouse?: WarehouseLocation; initialPurchaseId?: string; initialImport?: boolean;
  locationName: (id?: string | null) => string; onResetWarehouse: () => void;
}) {
  const { canAction, canEditSection, canSection } = usePermissions();
  const canEdit = canEditSection('warehouse') && canAction('warehouseReceive') && canAction('warehouseCosts');
  const canExport = canAction('warehouseCosts') && canAction('exportReports');
  const canViewAccounts = canSection('finance');
  const canPay = canEdit && canEditSection('finance');
  const allowedColumns = canSection('finance') ? allColumns : allColumns.filter((key) => key !== 'fundingAccounts');
  const resetColumns = canSection('finance') ? defaultColumns : defaultColumns.filter((key) => key !== 'fundingAccounts');
  const t = useT();
  const wide = useWindowDimensions().width >= 1024;
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<Opened | null>(() => initialPurchaseId ? { id: initialPurchaseId }
    : initialImport ? { id: null, importInvoice: true } : null);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [search, setSearch] = useState('');
  const [selectedSuppliers, setSelectedSuppliers] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [extraFilters, setExtraFilters] = useState(false);
  const [showImport, setShowImport] = useState(!importBannerHidden);
  const [ascending, setAscending] = useState(false);
  const [printError, setPrintError] = useState('');
  const resetPage = () => { setPage(1); setExpanded(new Set()); };
  const period = useWarehouseListPeriod('all', 'Период', resetPage);
  const [savedColumns, saveColumns] = useColumnPreference<Column>('warehouse-supplies', []);
  const columns = visibleWarehouseColumns(savedColumns, resetColumns, allowedColumns);
  const filters: PurchaseListFilter = {
    from: period.range.dateFrom, to: period.range.dateTo, search: search.trim() || undefined, warehouseId, status: status || undefined,
    paymentStatus: paymentStatus || undefined, suppliers: selectedSuppliers, categories: selectedCategories, dateSort: ascending ? 'asc' : 'desc',
  };
  const query = usePurchases(filters);
  const suppliers = useWarehouseSuppliers();
  const items = useIngredients('');
  const accounts = canViewAccounts ? selectedAccounts : [];
  // PWA: the «Счёт» filter narrows the loaded list; totals and pages follow it.
  const records = (query.data ?? []).filter((purchase) => !accounts.length
    || purchase.fundingAccounts?.some((account) => accounts.includes(account)));
  const accountOptions = uniqueOptions([...accounts, ...(query.data ?? []).flatMap((purchase) => purchase.fundingAccounts ?? [])]);
  const filtered = !!(search || status || paymentStatus || warehouseId || period.active || selectedSuppliers.length || selectedCategories.length || accounts.length);
  const pages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const currentRows = records.slice(offset, offset + PAGE_SIZE);
  const totals = {
    totalAmount: records.reduce((sum, purchase) => sum + Math.round(purchase.totalAmount * 100), 0) / 100,
    paidAmount: records.reduce((sum, purchase) => sum + Math.round((purchase.paidAmount ?? 0) * 100), 0) / 100,
    debtAmount: records.reduce((sum, purchase) => sum + Math.round((purchase.debtAmount ?? 0) * 100), 0) / 100,
  };
  const incomplete = records.some((purchase) => purchase.paymentStatus === 'untracked');
  const hasRecordedSettlement = records.some((purchase) => purchase.paidAmount != null);
  const update = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); resetPage(); };

  function cell(purchase: Purchase, key: Column): string {
    switch (key) {
      case 'number': return String(purchase.number);
      case 'date': return formatDocumentListDate(purchase.effectiveAt ?? purchase.postedAt ?? purchase.date);
      case 'supplier': return purchase.supplier;
      case 'warehouse': return locationName(purchase.warehouseId);
      case 'fundingAccounts': return purchase.fundingAccounts?.join(', ') || '—';
      case 'products': return purchase.productNames?.length
        ? purchase.productNames.join(', ') + (purchase.itemsCount > purchase.productNames.length ? '…' : '') : '—';
      case 'note': return purchase.note || '—';
      case 'status': return purchaseStatus(purchase.status);
      case 'totalAmount': return balanceMoney(purchase.totalAmount);
      case 'paymentStatus':
        if (purchase.status !== 'completed') return purchaseStatus(purchase.status);
        return purchase.paymentStatus ? registerPaymentLabels[purchase.paymentStatus as PurchasePaymentStatus] : '—';
      case 'paidAmount': return purchase.paidAmount == null ? '—' : balanceMoney(purchase.paidAmount);
      case 'debtAmount': return purchase.debtAmount == null ? '—' : balanceMoney(purchase.debtAmount);
    }
  }
  function footerText(key: Column) {
    if (key === 'totalAmount') return balanceMoney(totals.totalAmount);
    if (key !== 'paidAmount' && key !== 'debtAmount') return '';
    return hasRecordedSettlement ? balanceMoney(totals[key]) : '—';
  }
  const footerNote = (key: Column) => incomplete && hasRecordedSettlement && (key === 'paidAmount' || key === 'debtAmount')
    ? <Text style={styles.muted} translate>По сверенным</Text> : null;
  function toggleLines(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function printList() {
    setPrintError('');
    const totalsLabel = columns.filter((key) => moneyColumns.includes(key)).map((key) =>
      `${supplyColumns[key].label} — ${footerText(key)}${incomplete && hasRecordedSettlement && key !== 'totalAmount' ? ' (по сверенным)' : ''}`);
    void printWarehouseTable('Поставки', `Документов — ${records.length}`, columns.map((key) => supplyColumns[key].label),
      records.map((purchase) => columns.map((key) => cell(purchase, key))), { title: 'Итого', text: totalsLabel.join('\n') })
      .catch((error) => setPrintError(apiError(error)));
  }
  const actions = (purchase: Purchase) => <View style={styles.rowActions}>
    <WarehouseRowIconButton icon="details" label={`Детали поставки ${purchase.number}`} expanded={expanded.has(purchase.id)}
      onPress={() => toggleLines(purchase.id)} />
    {canEdit && purchase.status !== 'cancelled' ? <WarehouseRowIconButton icon="edit" label={`Редактировать поставку ${purchase.number}`}
      onPress={() => setOpened({ id: purchase.id, correcting: purchase.status === 'completed' })} /> : null}
    <WarehouseRowMenu label={`поставка ${purchase.number}`} actions={[
      { label: 'Открыть поставку', onAction: () => setOpened({ id: purchase.id }) },
      ...(canPay && purchase.status === 'completed' && Number(purchase.debtAmount) > 0
        ? [{ label: 'Добавить платёж', onAction: () => setOpened({ id: purchase.id, payment: true }) }] : []),
    ]} />
  </View>;
  const valueCell = (purchase: Purchase, key: Column) => key === 'status'
    ? <WarehouseStatusChip status={purchase.status}>{cell(purchase, key)}</WarehouseStatusChip>
    : key === 'paymentStatus' && cell(purchase, key) !== '—'
      ? <WarehousePaymentChip status={purchase.status === 'completed' ? purchase.paymentStatus : purchase.status}>{cell(purchase, key)}</WarehousePaymentChip>
      : <Text numberOfLines={2} style={[styles.value, wide && moneyColumns.includes(key) && styles.money]}>{cell(purchase, key)}</Text>;

  return <View style={styles.stack} accessibilityLabel="Реестр поставок">
    <WorkspaceHeaderCount count={query.isSuccess ? records.length : undefined} />
    <WorkspaceHeaderActions>
      <WarehouseColumnButton columns={columns} available={allowedColumns} resetColumns={resetColumns}
        label={(key) => supplyColumns[key].label}
        onChange={(next) => saveColumns(next.join(',') === resetColumns.join(',') ? [] : next)} />
      {canExport ? <WarehouseWorkbook iconOnly label="Экспорт" url={purchaseWorkbookUrl({ ...filters, accounts }, columns)} filename="Поставки.xlsx" /> : null}
      {canExport ? <WarehouseToolButton icon="adminPrinter" label="Печать" disabled={!query.isSuccess || !records.length} onPress={printList} /> : null}
      {period.filter}
      {canEdit ? <WarehouseTextTool icon="import" label="Импорт с ИИ" disabled={!defaultWarehouse}
        onPress={() => setOpened({ id: null, importInvoice: true })} /> : null}
      {canEdit ? <Button title="Добавить" size="md" disabled={!defaultWarehouse} onPress={() => setOpened({ id: null })} /> : null}
    </WorkspaceHeaderActions>
    {canEdit && showImport ? <View style={styles.banner}>
      <PwaIcon name="import" size={26} color={colors.primary} />
      <View style={styles.bannerText}>
        <Text style={styles.strong} translate>Импорт накладных</Text>
        <Text style={styles.muted} translate>Распознайте товары, количества и цены из фото, PDF или таблицы.</Text>
      </View>
      <WarehouseTextTool label="Распознать" disabled={!defaultWarehouse} onPress={() => setOpened({ id: null, importInvoice: true })} />
      <FastPressable accessibilityRole="button" accessibilityLabel="Скрыть подсказку об импорте" hitSlop={8} style={styles.linkAction}
        onPress={() => { importBannerHidden = true; setShowImport(false); }}>
        <Text style={styles.bannerClose}>×</Text>
      </FastPressable>
    </View> : null}
    <Card style={styles.surface}>
      <View style={styles.toolbar}>
        <WorkspaceSearch label="Поиск поставок" value={search} onChange={update(setSearch)} />
        <MultiChoiceFilter label="Поставщик" value={selectedSuppliers} onChange={update(setSelectedSuppliers)}
          options={uniqueOptions([...selectedSuppliers, ...(suppliers.data ?? []).map((entry) => entry.name), ...(query.data ?? []).map((entry) => entry.supplier)])} />
        {warehouseFilter}
        {canViewAccounts ? <MultiChoiceFilter label="Счёт" value={accounts} options={accountOptions} onChange={update(setSelectedAccounts)} /> : null}
        <MultiChoiceFilter label="Категории" value={selectedCategories} onChange={update(setSelectedCategories)}
          options={uniqueOptions([...selectedCategories, ...(items.data ?? []).map((entry) => entry.category)])} />
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: extraFilters }} style={styles.more}
          onPress={() => setExtraFilters(!extraFilters)}><Text style={styles.moreText} translate>+ Фильтр</Text></FastPressable>
        {extraFilters || paymentStatus ? <ChoiceFilter label="Оплата поставки" value={paymentStatus} options={paymentStates} onChange={update(setPaymentStatus)} /> : null}
        {extraFilters || status ? <ChoiceFilter label="Статус поставки" value={status} options={states} onChange={update(setStatus)} /> : null}
        {filtered ? <FastPressable accessibilityRole="button" style={styles.more} onPress={() => {
          setSearch(''); setSelectedSuppliers([]); setSelectedCategories([]); setStatus(''); setPaymentStatus(''); setSelectedAccounts([]);
          period.reset(); onResetWarehouse(); resetPage();
        }}><Text style={styles.moreText} translate>Сбросить всё</Text></FastPressable> : null}
      </View>
      {printError ? <Text accessibilityRole="alert" style={[styles.error, styles.toolbar]}>{printError}</Text> : null}
      {query.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} />
        : query.isError ? <View style={styles.toolbar}>
          <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
          <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
        </View> : !records.length ? <Text style={styles.empty} translate>{filtered ? 'Поставки не найдены. Измените поиск или фильтры.' : 'Поставок пока нет.'}</Text>
        : <>
          {wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
            <View>
              <View style={styles.tableRow}>
                {columns.map((key) => key === 'date'
                  ? <FastPressable key={key} accessibilityRole="button" style={[styles.cell, { width: supplyColumns[key].width }]} onPress={() => update(setAscending)(!ascending)}>
                    <Text style={styles.muted}>{t('Дата')} {ascending ? '▴' : '▾'}</Text>
                  </FastPressable>
                  : <Text key={key} style={[styles.muted, styles.cell, { width: supplyColumns[key].width }, moneyColumns.includes(key) && styles.money]} translate>{supplyColumns[key].label}</Text>)}
                <View style={styles.tableActions} />
              </View>
              {currentRows.map((purchase) => <View key={purchase.id}>
                <View style={[styles.tableRow, expanded.has(purchase.id) && styles.expandedRow]}>
                  {columns.map((key) => key === 'number'
                    ? <FastPressable accessibilityRole="button" accessibilityLabel={`Открыть поставку ${purchase.number}`} key={key}
                      style={[styles.cell, { width: supplyColumns[key].width }]} onPress={() => setOpened({ id: purchase.id })}>
                      <Text style={styles.link}>{cell(purchase, key)}</Text></FastPressable>
                    : <View key={key} style={[styles.cell, { width: supplyColumns[key].width }]}>{valueCell(purchase, key)}</View>)}
                  <View style={styles.tableActions}>{actions(purchase)}</View>
                </View>
                {expanded.has(purchase.id) && <SupplyLines id={purchase.id} number={purchase.number} />}
              </View>)}
              {columns.some((key) => moneyColumns.includes(key)) ? <View style={[styles.tableRow, styles.totalRow]}>
                {columns.map((key, index) => <View key={key} style={[styles.cell, { width: supplyColumns[key].width }]}>
                  <Text style={[styles.strong, moneyColumns.includes(key) && styles.money]} translate={index === 0}>{index === 0 ? 'Итого' : footerText(key)}</Text>
                  {footerNote(key)}
                </View>)}
                <View style={styles.tableActions} />
              </View> : null}
            </View>
          </ScrollView> : <>
            {currentRows.map((purchase) => <View style={styles.card} key={purchase.id}>
              <View style={styles.spread}>
                <FastPressable onPress={() => setOpened({ id: purchase.id })} accessibilityRole="button">
                  <Text style={styles.link}>Поставка {purchaseNumber(purchase.number)}</Text>
                </FastPressable>
                {columns.includes('totalAmount') ? <Text style={[styles.value, styles.strong]}>{balanceMoney(purchase.totalAmount)}</Text> : null}
              </View>
              <View style={styles.values}>
                {columns.filter((key) => key !== 'number' && key !== 'totalAmount').map((key) =>
                  <View style={styles.metric} key={key}><Text style={styles.muted} translate>{supplyColumns[key].label}</Text>{valueCell(purchase, key)}</View>)}
              </View>
              {actions(purchase)}
              {expanded.has(purchase.id) && <SupplyLines id={purchase.id} number={purchase.number} />}
            </View>)}
            {columns.filter((key) => moneyColumns.includes(key)).map((key) => <View key={key} style={[styles.spread, styles.footer]}>
              <Text style={styles.strong} translate>{key === 'totalAmount' ? 'Итого' : supplyColumns[key].label}</Text>
              <View style={styles.footerValue}><Text style={styles.strong}>{footerText(key)}</Text>{footerNote(key)}</View>
            </View>)}
          </>}
          {pages > 1 ? <View style={[styles.pagination, styles.footer]} accessibilityLabel="Страницы поставок">
            <Text style={styles.muted}>{offset + 1}–{Math.min(offset + PAGE_SIZE, records.length)} из {records.length}</Text>
            <FastPressable accessibilityRole="button" accessibilityLabel="Предыдущая страница поставок" disabled={currentPage <= 1}
              style={[styles.pageButton, currentPage <= 1 && styles.disabled]} onPress={() => update(setPage)(currentPage - 1)}><Text>‹</Text></FastPressable>
            <Text style={styles.muted}>Страница {currentPage} из {pages}</Text>
            <FastPressable accessibilityRole="button" accessibilityLabel="Следующая страница поставок" disabled={currentPage >= pages}
              style={[styles.pageButton, currentPage >= pages && styles.disabled]} onPress={() => update(setPage)(currentPage + 1)}><Text>›</Text></FastPressable>
          </View> : null}
        </>}
    </Card>
    {opened ? <PurchaseEditor key={`${opened.id ?? 'new'}:${opened.payment ? 'payment' : opened.importInvoice ? 'import' : ''}`}
      purchaseId={opened.id} initialCorrecting={opened.correcting} importInvoice={opened.importInvoice} openPayment={opened.payment}
      warehouse={defaultWarehouse} warehouseLabel={locationName} onClose={() => setOpened(null)}
      onProcessPayment={(id) => setOpened({ id, payment: true })} /> : null}
  </View>;
}

function SupplyLines({ id, number }: { id: string; number: number }) {
  const query = usePurchase(id);
  return <View style={styles.details} accessibilityLabel={`Позиции поставки ${number}`}>
    {query.isPending ? <ActivityIndicator color={colors.primary} /> : query.isError ? <>
      <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
    </> : <>
      <View style={[styles.spread, styles.detailRow]}>
        <Text style={[styles.muted, styles.lineName]} translate>Товар</Text>
        <Text style={[styles.muted, styles.lineNumber]} accessibilityLabel="Количество" translate>Кол-во</Text>
        <Text style={[styles.muted, styles.lineNumber]} translate>Сумма</Text>
      </View>
      {!query.data.items?.length && <Text style={styles.muted} translate>В поставке нет позиций.</Text>}
      {query.data.items?.map((item) => <View style={[styles.spread, styles.detailRow]} key={item.id}>
        <Text style={[styles.value, styles.lineName]}>{item.ingredientName}</Text>
        <Text style={[styles.value, styles.lineNumber]}>{balanceQuantity(item.quantity, item.unit, item.packageId ? 'count' : undefined)}</Text>
        <Text style={[styles.value, styles.lineNumber]}>{balanceMoney(item.totalWithTax ?? item.total)}</Text>
      </View>)}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  surface: { padding: 0, overflow: 'hidden' },
  banner: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 5,
    borderWidth: 1, borderColor: 'rgba(0,91,255,0.17)', backgroundColor: 'rgba(0,91,255,0.10)' },
  bannerText: { flex: 1, minWidth: 180, gap: 2 },
  bannerClose: { fontSize: 20, color: colors.textMuted },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: 12, gap: spacing.sm },
  more: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  moreText: { fontSize: 14, color: colors.primary },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  card: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 14, paddingHorizontal: 10, gap: 9 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border },
  expandedRow: { backgroundColor: colors.background },
  totalRow: { borderTopWidth: 1 },
  cell: { paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  tableActions: { width: 136 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  values: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  metric: { width: '50%', paddingRight: 14, gap: 2 },
  value: { fontSize: 14, color: colors.textPrimary },
  money: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { color: colors.primary, fontWeight: '500', fontSize: 14 },
  linkAction: { minHeight: 32, minWidth: 28, alignItems: 'flex-start', justifyContent: 'center' },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  footer: { padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  footerValue: { alignItems: 'flex-end' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  pageButton: { minHeight: 32, minWidth: 28, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  details: { paddingHorizontal: spacing.sm, backgroundColor: colors.background },
  detailRow: { minHeight: 33, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  lineName: { flex: 1 },
  lineNumber: { width: '26%', textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { color: colors.textMuted, textAlign: 'center', padding: spacing.lg },
  loading: { padding: spacing.lg },
  error: { color: colors.danger },
});
