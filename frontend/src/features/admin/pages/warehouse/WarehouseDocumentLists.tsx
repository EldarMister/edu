import { IconExport } from '@/features/admin/components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { Fragment, useState, type ReactNode } from 'react';
import { ColumnButton } from '../../components/ColumnControl';
import { RowIconButton } from '../../components/RowIconButton';
import { RowActionMenu } from '../../components/RowActionMenu';
import { Select } from '@/components/Select';
import { Modal } from '@/components/Modal';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useNotifications } from '@/store/notifications';
import { apiError } from '@/lib/api';
import {
  qty,
  downloadProductionRegister,
  useProductionJournal,
  type ProductionBatch,
  type WarehouseLocation,
} from './api';
import { downloadTransferRegister, downloadWriteoffRegister, useRemoveWriteoff, useRestoreWriteoff, useStockDocument, useStockDocuments, useWriteoffReasons, type StockDocument, type StockDocumentKind } from './stock-documents-api';
import { inventoryPostedVariance } from './inventory-workflow';
import { documentDisplayStatus, documentStatus, formatDocumentDate, formatVariance, WRITEOFF_REASONS, writeoffPostedTotals, writeoffReasonLabel, type StockDocumentDisplayStatus } from './stock-document-format';
import { useListPeriod } from './ListPeriodFilter';
import { balanceMoney } from './balance-format';
import { QueryState } from './WarehouseUi';
import { unitLabel } from './units';
import { usePageFilters } from './workspace-route';
import { WarehouseFilters } from './WarehouseFilters';
import { useWriteoffOptions } from './writeoff-api';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '../WorkspaceHeader';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { warehouseDay } from './warehouse-period';
import { WarehouseMultiFilter, warehouseMultiFilterValues } from './WarehouseMultiFilter';

import { visibleWarehouseColumns, WarehouseColumnSettings } from './WarehouseColumnSettings';
import { RemoveDirectoryEntry } from './RemoveDirectoryEntry';
import { WriteoffReasonBadge } from './WriteoffReasonBadge';

const registerColumnLabels = {
  amountWithVat: 'Сумма с НДС', amountWithoutVat: 'Сумма без НДС', date: 'Дата', products: 'Товары', note: 'Комментарий', amount: 'Сумма', employee: 'Сотрудник',
  warehouses: 'Склад', categories: 'Категории', reason: 'Причина',
};
type RegisterColumn = keyof typeof registerColumnLabels;
const transferCatalogColumns: RegisterColumn[] = ['date', 'products', 'note', 'amountWithVat', 'amountWithoutVat', 'amount', 'employee', 'warehouses'];
const writeoffColumns: RegisterColumn[] = ['date', 'warehouses', 'products', 'amount', 'employee', 'reason', 'categories', 'note'];
export const noWriteoffReason = '__none';
const writeoffProductKey = ({ kind, sourceId }: { kind: 'ingredient' | 'dish'; sourceId: string }) => `${kind}:${sourceId}`;

function parseDocumentAmount(value: string) {
  const parsed = Number(value.trim().replace(',', '.'));
  return value.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function DocumentList({
  kind, warehouseId, filters, locations, onOpen, onCreate, onCopy,
}: {
  kind: Exclude<StockDocumentKind, 'supplier_return'>;
  warehouseId?: string;
  locations: WarehouseLocation[];
  filters?: ReactNode;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onCopy?: (id: string) => void;
}) {
  const [conditions, updateConditions] = usePageFilters({
    [kind + 'Search']: '', [kind + 'Status']: '', [kind + 'Reason']: '', [kind + 'Category']: '', [kind + 'Employee']: '',
    [kind + 'Warehouses']: '', [kind + 'Products']: '', [kind + 'Comment']: '', [kind + 'MinAmount']: '', [kind + 'MaxAmount']: '',
    [kind + 'Page']: '1', [kind + 'Sort']: 'desc', warehouse: '',
    [kind + 'Period']: kind === 'transfer' ? 'month' : 'all', [kind + 'From']: '', [kind + 'To']: '',
  });
  const search = conditions[kind + 'Search'];
  const status = conditions[kind + 'Status'];
  const reasonValue = conditions[kind + 'Reason'];
  const employeeFilter = conditions[kind + 'Employee'];
  const transfer = kind === 'transfer';
  const inventory = kind === 'inventory';
  const writeoff = kind === 'writeoff';
  const selectedReasons = writeoff ? warehouseMultiFilterValues(reasonValue) : [];
  const selectedProducts = new Set(writeoff ? warehouseMultiFilterValues(conditions.writeoffProducts) : []);
  const reasons = useWriteoffReasons(writeoff, true);
  const writeoffOptions = useWriteoffOptions(writeoff);
  const remove = useRemoveWriteoff();
  const restore = useRestoreWriteoff();
  const [removing, setRemoving] = useState<StockDocument | null>(null);
  const [restoring, setRestoring] = useState<StockDocument | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = (id: string) => setExpanded((last) => last === id ? null : id);
  const warehouseSelection = conditions[kind + 'Warehouses'] || warehouseId || '';
  const selectedWarehouses = inventory ? [] : warehouseMultiFilterValues(warehouseSelection);
  const categories = kind === 'writeoff' ? warehouseMultiFilterValues(conditions.writeoffCategory) : [];
  const ascending = conditions[kind + 'Sort'] === 'asc';
  const changeFilter = (name: 'Search' | 'Status' | 'Reason' | 'Products' | 'Employee' | 'Comment' | 'MinAmount' | 'MaxAmount', value: string) =>
    updateConditions({ [kind + name]: value, [kind + 'Page']: '1' });
  const period = useListPeriod(kind, transfer ? 'month' : 'all');
  const query = useStockDocuments(inventory ? warehouseId : undefined, kind, search, writeoff);
  const categoryOptions = [...new Set([...categories, ...(query.data ?? []).flatMap((document) => document.categories ?? [])])]
    .sort((a, b) => a.localeCompare(b, 'ru'));
  const productOptions = new Map<string, string>();
  for (const document of query.data ?? []) {
    for (const product of document.writeoffProducts ?? []) productOptions.set(writeoffProductKey(product), product.name);
  }
  for (const product of writeoffOptions.data?.ingredients ?? []) {
    productOptions.set(writeoffProductKey({ kind: 'ingredient', sourceId: product.id }), product.name);
  }
  for (const product of writeoffOptions.data?.dishes ?? []) {
    productOptions.set(writeoffProductKey({ kind: 'dish', sourceId: product.id }), product.name);
  }
  const { can } = usePermissions();
  const costs = can('actions.warehouseCosts');
  const transferColumns = costs ? transferCatalogColumns : transferCatalogColumns.filter((key) => !key.startsWith('amount'));
  const [columnPreference, saveColumns] = useColumnPreference(transfer ? 'warehouse-transfers' : 'warehouse-writeoffs');
  const [editingColumns, setEditingColumns] = useState<HTMLButtonElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const notify = useNotifications((state) => state.push);
  const availableColumns = (transfer ? transferColumns : writeoffColumns).filter((key) => costs || key !== 'amount');
  const defaultColumns = availableColumns.filter((key) => key !== 'categories' && key !== 'note');
  const selectedColumns = visibleWarehouseColumns(columnPreference, defaultColumns, availableColumns);
  function columnLabel(key: RegisterColumn) {
    if (transfer && key === 'amount') return 'Учётная сумма';
    if (transfer && key === 'products') return 'Наименование';
    if (transfer && key === 'warehouses') return 'Склады';
    return registerColumnLabels[key];
  }
  const comment = inventory ? '' : conditions[kind + 'Comment'].trim().toLocaleLowerCase('ru');
  const minAmount = !inventory && costs ? parseDocumentAmount(conditions[kind + 'MinAmount']) : null;
  const maxAmount = !inventory && costs ? parseDocumentAmount(conditions[kind + 'MaxAmount']) : null;
  const canCreate = can(`actions.${kind === 'inventory' ? 'warehouseCount' : kind === 'writeoff' ? 'warehouseWriteoff' : 'warehouseTransfer'}`);
  const canApprove = can('actions.warehouseApprove');
  function writeoffMenu(document: StockDocument) {
    if (!writeoff) return null;
    const canManage = document.status === 'draft' || document.status === 'submitted' ? canCreate : canApprove;
    const label = `списание от ${formatDocumentListDate(operationDate(document))}`;
    if (document.deletedAt) return canManage ? <RowActionMenu label={label} actions={[{ label: 'Восстановить',
      onAction: () => { restore.reset(); setRestoring(document); } }]} /> : null;
    const actions = [
      ...(canCreate && onCopy ? [{ label: 'Копировать', onAction: () => onCopy(document.id) }] : []),
      ...(canManage ? [{ label: 'Удалить', danger: true, onAction: () => { remove.reset(); setRemoving(document); } }] : []),
    ];
    return actions.length > 0
      ? <RowActionMenu label={label} actions={actions} />
      : null;
  }
  const statuses: StockDocumentDisplayStatus[] = inventory
    ? ['draft', 'submitted', 'posted', 'reopened', 'reversed']
    : ['draft', 'submitted', 'posted', 'reversed', ...(writeoff ? ['deleted'] as const : [])];
  const operationDate = (document: StockDocument) => document.countedAt ?? document.effectiveAt ?? document.postedAt ?? document.createdAt;
  const documentEmployee = (document: StockDocument) => document.postedByName ?? document.createdByName;
  const employees = !inventory ? [...new Set((query.data ?? []).map(documentEmployee).filter((name): name is string => !!name))]
    .sort((a, b) => a.localeCompare(b, 'ru')) : [];
  const names = new Map(locations.map((location) => [location.id, location.name]));
  const filterAmount = (doc: StockDocument) => transfer ? doc.amountWithVat : doc.varianceValue == null ? null : Math.abs(doc.varianceValue);
  const rows = (query.data ?? []).filter((document) =>
    (!status || documentDisplayStatus(document) === status) &&
    (!selectedReasons.length || selectedReasons.includes(document.writeoffReasonId ?? document.reason ?? noWriteoffReason)) &&
    (!selectedProducts.size || document.writeoffProducts?.some((product) => selectedProducts.has(writeoffProductKey(product)))) &&
    (inventory || !employeeFilter || documentEmployee(document) === employeeFilter) &&
    (!comment || document.note?.toLocaleLowerCase('ru').includes(comment)) &&
    (minAmount == null || (filterAmount(document) != null && filterAmount(document)! >= minAmount)) &&
    (maxAmount == null || (filterAmount(document) != null && filterAmount(document)! <= maxAmount)) &&
    (!selectedWarehouses.length || selectedWarehouses.includes(document.warehouseId) ||
      selectedWarehouses.includes(document.destinationWarehouseId ?? '')) &&
    (!categories.length || document.categories?.some((category) => categories.includes(category))) &&
    period.includes(operationDate(document)),
  ).sort((a, b) => (new Date(operationDate(a)).getTime() - new Date(operationDate(b)).getTime()) * (ascending ? 1 : -1));
  const pageSize = 25;
  const pageCount = Math.ceil(rows.length / pageSize);
  const page = Math.min(Math.max(1, Number.parseInt(conditions[kind + 'Page'], 10) || 1), Math.max(1, pageCount));
  const visibleRows = inventory ? rows : rows.slice((page - 1) * pageSize, page * pageSize);
  const columns = inventory
    ? ['Склад', 'Начало периода', 'Дата и время проведения', 'Тип', ...(costs ? ['Результат'] : []), 'Статус', '']
    : [...selectedColumns.map(columnLabel), ''];
  const filtered = !!(search || status || employeeFilter || comment || minAmount != null || maxAmount != null || selectedProducts.size ||
    selectedReasons.length || categories.length || period.active || warehouseId || selectedWarehouses.length);
  const resetFilters = () => updateConditions({ [kind + 'Search']: '', [kind + 'Status']: '', [kind + 'Reason']: '',
    [kind + 'Page']: '1', [kind + 'Period']: 'all', [kind + 'From']: '', [kind + 'To']: '', [kind + 'Category']: '',
    [kind + 'Employee']: '', [kind + 'Warehouses']: '', [kind + 'Products']: '', [kind + 'Comment']: '', [kind + 'MinAmount']: '', [kind + 'MaxAmount']: '', warehouse: '' });
  const products = (document: StockDocument) => document.productNames?.length
    ? document.productNames.join(', ') + (document.itemsCount > document.productNames.length ? '…' : '')
    : document.itemsCount ? document.itemsCount + ' позиций' : 'Без продуктов';
  const employee = (document: StockDocument) => documentEmployee(document) ?? '—';
  const warehouses = (document: StockDocument) =>
    (names.get(document.warehouseId) ?? 'Склад') + (document.destinationWarehouseId ? ' → ' + (names.get(document.destinationWarehouseId) ?? 'Склад') : '');
  const amount = (document: StockDocument) => document.varianceValue == null
    ? '—'
    : inventory ? formatVariance(document.varianceValue) : balanceMoney(Math.abs(document.varianceValue));
  const dateCell = (value: string | null) => value
    ? <time dateTime={value} title={formatDocumentDate(value)}>{formatDocumentListDate(value)}</time>
    : <span className="text-text-muted">—</span>;
  const dateColumn = inventory ? 2 : selectedColumns.indexOf('date');
  async function exportRegister() {
    setExporting(true);
    try {
      const download = writeoff ? downloadWriteoffRegister : downloadTransferRegister;
      await download(rows.map(({ id }) => id), selectedColumns);
    } catch (error) {
      notify({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setExporting(false);
    }
  }
  const statusCell = (document: StockDocument) => {
    const state = documentDisplayStatus(document);
    return <span className="document-status" data-status={state}>{documentStatus(state)}</span>;
  };
  const registerDate = (document: StockDocument) => <>
    <button type="button" className="flex max-w-full items-center gap-2 whitespace-normal text-left text-primary"
      aria-expanded={writeoff ? expanded === document.id : undefined} onClick={() => writeoff ? toggle(document.id) : onOpen(document.id)}>
      {writeoff && <span aria-hidden>{expanded === document.id ? '⌄' : '›'}</span>}
      {dateCell(operationDate(document))}
    </button>
    {(document.status !== 'posted' || document.deletedAt) && <div className="mt-1 whitespace-normal">{statusCell(document)}</div>}
  </>;
  function registerCell(key: RegisterColumn, document: StockDocument) {
    if (key === 'date') return <td key={key}>{registerDate(document)}</td>;
    if (key === 'products') return <td key={key} title={products(document)}>
      <button className="line-clamp-2 w-full break-words text-left" onClick={() => onOpen(document.id)}>{products(document)}</button>
    </td>;
    if (key === 'amountWithVat' || key === 'amountWithoutVat') return <td key={key} className="whitespace-nowrap text-right tabular-nums">
      {document[key] == null ? document.postedAt ? 'Требует сверки' : '—' : balanceMoney(document[key]!)}</td>;
    if (key === 'amount') return <td key={key} className="whitespace-nowrap text-right tabular-nums" title={amount(document)}>{amount(document)}</td>;
    if (key === 'reason') return <td key={key}>
      <WriteoffReasonBadge id={document.writeoffReasonId ?? document.reason}>{writeoffReasonLabel(document)}</WriteoffReasonBadge>
    </td>;
    const values = {
      note: document.note || '—',
      employee: employee(document),
      warehouses: warehouses(document),
      categories: document.categories?.join(', ') || '—',
    };
    const value = values[key];
    return <td key={key} title={value}><span className="line-clamp-2 break-words">{value}</span></td>;
  }
  const postedTotals = writeoffPostedTotals(rows);
  const empty = <div className="poster-list-empty">
    <svg aria-hidden viewBox="0 0 40 40" fill="none"><path d="M11 11h18l6 16v6H5v-6l6-16Z" stroke="currentColor" strokeWidth="2.5"/><path d="M6 26h8l3 5h6l3-5h8" stroke="currentColor" strokeWidth="2.5"/></svg>
    <h3>{filtered ? 'Ничего не найдено' : inventory ? 'Здесь будут инвентаризации' : transfer ? 'Здесь будут перемещения' : 'Здесь будут списания'}</h3>
    <p>{filtered ? 'Попробуйте изменить поиск или фильтры.' : inventory ? 'Добавьте инвентаризацию, чтобы сравнить фактические и расчётные остатки.' : 'Нажмите «Добавить», чтобы создать первый документ.'}</p>
    {filtered && <button type="button" className="mt-3 text-sm text-primary" onClick={resetFilters}>Сбросить фильтры</button>}
  </div>;
  return (
    <div className={inventory ? 'poster-inventory-list' : 'poster-register-surface'}>
      {inventory && <WorkspaceHeaderCount count={query.isSuccess ? rows.length : undefined} />}
      <WorkspaceHeaderActions>
        {!inventory && <ColumnButton expanded={!!editingColumns} onClick={(event) => setEditingColumns(editingColumns ? null : event.currentTarget)} />}
        {!inventory && can('actions.exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label="Экспорт Excel" disabled={!rows.length || exporting}
          onClick={exportRegister} />}
        {canCreate && <button type="button" className="btn-primary btn-md" onClick={onCreate}>Добавить</button>}
      </WorkspaceHeaderActions>
      <div className="poster-toolbar">
        <WarehouseFilters view={kind} onClear={(patch) => updateConditions({ ...patch, [kind + 'Page']: '1' })} filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: period.filter,
            clear: period.preset !== (transfer ? 'month' : 'all')
              ? { [kind + 'Period']: transfer ? 'month' : 'all', [kind + 'From']: '', [kind + 'To']: '' } : undefined },
          { key: 'warehouse', label: transfer ? 'Склады' : 'Склад', defaultVisible: true,
            clear: warehouseSelection ? { [kind + 'Warehouses']: '', warehouse: '' } : undefined,
            control: inventory ? filters : <WarehouseMultiFilter label={transfer ? 'Склады' : 'Склад'} value={warehouseSelection}
              options={locations.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(value) => updateConditions({ [kind + 'Warehouses']: value, warehouse: '', [kind + 'Page']: '1' })} /> },
          { key: 'status', label: 'Статус документа', clear: status ? { [kind + 'Status']: '' } : undefined,
            control: <Select ariaLabel="Статус документа" value={status} onChange={(value) => changeFilter('Status', value)}
              options={[{ value: '', label: 'Все статусы' }, ...statuses.map((value) => ({ value, label: documentStatus(value) }))]} /> },
          ...(writeoff ? [
            { key: 'reason', label: 'Причина', defaultVisible: true, clear: selectedReasons.length ? { writeoffReason: '' } : undefined,
              control: <WarehouseMultiFilter label="Причина" value={reasonValue} onChange={(value) => changeFilter('Reason', value)}
                options={[{ value: noWriteoffReason, label: 'Без причины' },
                  ...(reasons.data?.map(({ id, label, archived }) => ({ value: id, label: archived ? `${label} (удалена)` : label })) ?? WRITEOFF_REASONS)]} /> },
            { key: 'category', label: 'Категории', clear: categories.length ? { writeoffCategory: '' } : undefined,
              control: <WarehouseMultiFilter label="Категории" value={conditions.writeoffCategory}
                options={categoryOptions.map((category) => ({ value: category, label: category }))}
                onChange={(value) => updateConditions({ writeoffCategory: value, writeoffPage: '1' })} /> },
            { key: 'products', label: 'Товары', clear: selectedProducts.size ? { writeoffProducts: '' } : undefined,
              control: <WarehouseMultiFilter label="Товары" value={conditions.writeoffProducts}
                options={[...productOptions].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'ru'))}
                onChange={(value) => changeFilter('Products', value)} /> },
          ] : []),
          ...(!inventory ? [
            { key: 'employee', label: 'Сотрудник', clear: employeeFilter ? { [kind + 'Employee']: '' } : undefined,
              control: <Select ariaLabel="Сотрудник" value={employeeFilter} onChange={(value) => changeFilter('Employee', value)}
                options={[{ value: '', label: 'Все сотрудники' }, ...employees.map((name) => ({ value: name, label: name }))]} /> },
            { key: 'comment', label: 'Комментарий', clear: comment ? { [kind + 'Comment']: '' } : undefined,
              control: <input aria-label="Комментарий" placeholder="Комментарий" className="input w-40"
                value={conditions[kind + 'Comment']} onChange={(event) => changeFilter('Comment', event.target.value)} /> },
          ] : []),
          ...(!inventory && costs ? [
            { key: 'amount', label: transfer ? 'Сумма с НДС' : 'Сумма', clear: minAmount != null || maxAmount != null ? { [kind + 'MinAmount']: '', [kind + 'MaxAmount']: '' } : undefined,
              control: <fieldset className="flex max-w-full items-center gap-2">
                <legend className="sr-only">Сумма, с</legend>
                <input aria-label="Сумма от" placeholder="Сумма от" className="input w-28" type="number" min="0" step="any"
                  value={conditions[kind + 'MinAmount']} onChange={(event) => changeFilter('MinAmount', event.target.value)} />
                <input aria-label="Сумма до" placeholder="Сумма до" className="input w-28" type="number" min="0" step="any"
                  value={conditions[kind + 'MaxAmount']} onChange={(event) => changeFilter('MaxAmount', event.target.value)} />
              </fieldset> },
          ] : []),
        ]} />
        <WorkspaceSearch label="Поиск документов" placeholder={inventory ? 'Быстрый поиск' : 'Поиск...'} value={search} onChange={(value) => changeFilter('Search', value)} />
        {filtered && <button type="button" className="text-sm text-text-muted" onClick={resetFilters}>Сбросить всё</button>}
      </div>
      {!inventory && editingColumns && <WarehouseColumnSettings anchor={editingColumns} columns={selectedColumns} defaults={availableColumns} resetColumns={defaultColumns}
        label={columnLabel} onClose={() => setEditingColumns(null)}
        onChange={(selection) => {
          const joined = selection.join(',');
          saveColumns(joined === defaultColumns.join(',') ? '' : joined);
        }} />}
      <QueryState pending={query.isPending} error={query.error}>
        <div className="hidden overflow-x-auto md:block">
          <table className="poster-table poster-register-table w-full min-w-[780px] text-left text-sm">
            <thead><tr>{columns.map((heading, index) => <th key={index} scope="col" className={['Сумма', 'Результат'].includes(heading) ? 'text-right' : ''}
              aria-sort={index === dateColumn ? ascending ? 'ascending' : 'descending' : undefined}>
              {index === dateColumn ? <button type="button" className="flex items-center gap-2" onClick={() => updateConditions({ [kind + 'Sort']: ascending ? 'desc' : 'asc', [kind + 'Page']: '1' })}>
                {heading} <span aria-hidden="true">{ascending ? '↑' : '↓'}</span>
              </button> : heading}
            </th>)}</tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan={columns.length}>{empty}</td></tr>}
              {visibleRows.map((document) => <Fragment key={document.id}><tr data-writeoff-deleted={!!document.deletedAt || undefined}>
                {inventory ? <>
                  <td><button className="text-primary" onClick={() => onOpen(document.id)}>{warehouses(document)}</button></td>
                  <td className="whitespace-nowrap">{dateCell(document.periodStartAt ?? null)}</td>
                  <td className="whitespace-nowrap">{dateCell(operationDate(document))}</td>
                  <td>{document.mode === 'full' ? 'Полная' : 'Частичная'}</td>
                  {costs && <td className="whitespace-nowrap text-right tabular-nums">{amount(document)}</td>}
                  <td>{statusCell(document)}</td>
                </> : selectedColumns.map((key) => registerCell(key, document))}
                <td><div className="poster-row-actions">
                  {document.deletedAt && dateColumn < 0 && statusCell(document)}
                  {writeoff && dateColumn < 0 && <button type="button" aria-expanded={expanded === document.id} onClick={() => toggle(document.id)}>Состав</button>}
                  {!document.deletedAt && (document.status === 'draft' || (writeoff && document.status === 'posted' && canCreate && canApprove))
                    ? <RowIconButton icon="edit" label="Редактировать документ" onClick={() => onOpen(document.id)} />
                    : <button type="button" onClick={() => onOpen(document.id)}>{inventory ? 'Посмотреть' : 'Открыть'}</button>}
                  {transfer && canCreate && onCopy && <button type="button" onClick={() => onCopy(document.id)}>Копировать</button>}
                  {writeoffMenu(document)}
                </div></td>
              </tr>
              {writeoff && expanded === document.id && <tr><td colSpan={columns.length} className="!bg-background !p-3">
                <WriteoffRegisterDetails id={document.id} costs={costs} />
              </td></tr>}</Fragment>)}
            </tbody>
            {writeoff && rows.length > 0 && <tfoot><tr className="border-t border-border font-medium">
              {selectedColumns.map((column, index) => <td key={column} className={column === 'amount' ? 'text-right tabular-nums' : ''}>
                {column === 'amount' ? <>{index === 0 && 'Итого: '}{balanceMoney(postedTotals.amount)}{postedTotals.partial && ' · неполная оценка'}</>
                  : index === 0 ? `Проведено: ${postedTotals.count}` : null}
              </td>)}
              <td />
            </tr></tfoot>}
          </table>
        </div>
        <div className="divide-y divide-border md:hidden">
          {!rows.length && empty}
          {visibleRows.map((document) => <div key={document.id} data-writeoff-deleted={!!document.deletedAt || undefined}>
            <button className="block w-full space-y-2 p-4 text-left" onClick={() => onOpen(document.id)}>
            <span className="flex justify-between gap-2"><span className="font-medium text-primary">{inventory ? warehouses(document) : products(document)}</span>{costs && (inventory || selectedColumns.includes('amount')) && <span className="whitespace-nowrap">{amount(document)}</span>}</span>
            {inventory && <span className="block text-xs text-text-muted">Начало периода {dateCell(document.periodStartAt ?? null)}</span>}
            <span className="block text-xs text-text-muted">{formatDocumentListDate(operationDate(document))} · {inventory ? document.mode === 'full' ? 'Полная' : 'Частичная' : warehouses(document)}</span>
            {!inventory && selectedColumns.includes('note') && document.note && <span className="block text-xs text-text-secondary">{document.note}</span>}
            {costs && transfer && (['amountWithVat','amountWithoutVat'] as const).filter((key) => selectedColumns.includes(key)).map((key) =>
              <span key={key} className="block text-xs">{columnLabel(key)} {document[key] == null ? document.postedAt ? 'Требует сверки' : '—' : balanceMoney(document[key]!)}</span>)}
            {writeoff && selectedColumns.includes('reason') && <span className="block text-xs text-text-secondary">
              <WriteoffReasonBadge id={document.writeoffReasonId ?? document.reason}>{writeoffReasonLabel(document)}</WriteoffReasonBadge>
            </span>}
            <span className="flex items-center justify-between gap-2 text-xs">{statusCell(document)}<span>{inventory && document.postedAt && !document.reopenedAt ? 'Проведена ' + formatDocumentDate(document.postedAt) : inventory ? document.createdByName : employee(document)}</span></span>
          </button>{writeoff && <div className="px-4 pb-3">
            <div className="flex items-center justify-between gap-2">
              <button type="button" className="text-sm text-primary" aria-expanded={expanded === document.id}
                onClick={() => toggle(document.id)}>Позиции списания</button>
              {writeoffMenu(document)}
            </div>
            {expanded === document.id && <div className="mt-2 bg-background"><WriteoffRegisterDetails id={document.id} costs={costs} /></div>}
          </div>}</div>)}
        </div>
        {(!inventory || !!rows.length) && <div className="poster-register-footer flex flex-wrap items-center gap-4">
          {!inventory ? <nav aria-label="Страницы документов" className="flex flex-wrap items-center gap-3">
            <button type="button" className="min-h-8 px-1 disabled:opacity-35" aria-label="Первая страница" disabled={page <= 1} onClick={() => updateConditions({ [kind + 'Page']: '1' })}>«</button>
            <button type="button" className="min-h-8 px-1 disabled:opacity-35" aria-label="Предыдущая страница" disabled={page <= 1} onClick={() => updateConditions({ [kind + 'Page']: String(page - 1) })}>‹</button>
            <span>Страница {pageCount ? page : 0} из {pageCount}</span>
            <button type="button" className="min-h-8 px-1 disabled:opacity-35" aria-label="Следующая страница" disabled={!pageCount || page >= pageCount} onClick={() => updateConditions({ [kind + 'Page']: String(page + 1) })}>›</button>
            <button type="button" className="min-h-8 px-1 disabled:opacity-35" aria-label="Последняя страница" disabled={!pageCount || page >= pageCount} onClick={() => updateConditions({ [kind + 'Page']: String(pageCount) })}>»</button>
            <span>{rows.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, rows.length)} из {rows.length}</span>
          </nav> : <>Всего: {rows.length}</>}
          {transfer && costs && rows.length > 0 && <span>Сумма с НДС {rows.some((doc) => doc.amountWithVat == null) ? 'Требует сверки' : balanceMoney(rows.reduce((sum, doc) => sum + doc.amountWithVat!, 0))}</span>}
          {!transfer && !writeoff && costs && rows.length > 0 && <span>{inventory ? 'Результат проведённых' : 'Сумма'}: {inventory ? formatVariance(inventoryPostedVariance(rows)) : rows.some((document) => document.varianceValue == null) ? '—' : balanceMoney(rows.reduce((sum, document) => sum + Math.abs(document.varianceValue!), 0))}</span>}
          {writeoff && costs && rows.length > 0 && <span className="md:hidden">Итого по проведённым {balanceMoney(postedTotals.amount)}{postedTotals.partial && ' · неполная оценка'}</span>}
        </div>}
      </QueryState>
      {removing && <RemoveDirectoryEntry title="Удалить списание?" pending={remove.isPending} error={remove.error}
        onClose={() => setRemoving(null)} onRemove={() => remove.mutate(removing, { onSuccess: () => {
          if (expanded === removing.id) setExpanded(null);
          setRemoving(null);
          notify({ message: 'Списание удалено', type: 'danger', at: new Date().toISOString() });
        } })}>
        {removing.status === 'posted'
          ? 'Позиции вернутся на склад. Документ останется в списке со статусом «Удалено», его можно восстановить.'
          : 'Документ останется в списке со статусом «Удалено», его можно восстановить.'}
      </RemoveDirectoryEntry>}
      {restoring && <Modal open manageFocus title="Восстановить списание?" onClose={() => { if (!restore.isPending) setRestoring(null); }}
        footer={<div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary btn-md" disabled={restore.isPending} onClick={() => setRestoring(null)}>Отмена</button>
          <button type="button" className="btn-primary btn-md" disabled={restore.isPending}
            onClick={() => restore.mutate(restoring, { onSuccess: (saved) => {
              const message = saved.status === 'posted' ? 'Списание восстановлено, остатки обновлены.'
                : saved.status === 'reversed' ? 'Документ восстановлен со статусом «Сторнирован».' : 'Документ восстановлен.';
              notify({ message, type: 'success', at: new Date().toISOString() });
              setRestoring(null);
            } })}>Восстановить</button>
        </div>}>
        <p className="text-sm text-text-secondary">Документ вернётся в работу. Если удаление отменило складское проведение, позиции снова будут списаны.</p>
        {restore.error && <p role="alert" className="mt-3 text-sm text-danger">{apiError(restore.error)}</p>}
      </Modal>}
    </div>
  );
}

function WriteoffRegisterDetails({ id, costs }: { id: string; costs: boolean }) {
  const query = useStockDocument(id);
  const document = query.data;
  const lines = document?.sourceLines?.map((line) => ({ id: line.sourceLineId, name: line.name, details: line.details,
    quantity: line.quantity, unit: line.packageName ?? line.unit, cost: line.total }))
    ?? (document?.items ?? []).map((line) => ({ id: line.ingredientId, name: line.name, details: undefined,
      quantity: line.quantity, unit: line.unit, cost: line.value }));
  return <QueryState pending={query.isPending} error={query.error} empty={!lines.length}>
    <div className="overflow-x-auto"><table className="poster-table w-full min-w-[400px] text-left text-sm">
      <thead><tr><th>Наименование</th><th>Детали</th><th>Количество</th>{costs && <th className="text-right">Сумма</th>}</tr></thead>
      <tbody>{lines.map((line) => <tr key={line.id}>
        <td>{line.name}</td><td className="whitespace-normal break-words">{line.details || '—'}</td>
        <td className="whitespace-nowrap">{line.quantity == null ? '—' : qty(line.quantity, line.unit)}</td>
        {costs && <td className="whitespace-nowrap text-right">{line.cost == null ? '—' : balanceMoney(Math.abs(line.cost))}</td>}
      </tr>)}</tbody>
    </table></div>
  </QueryState>;
}

export function ProductionList({
  warehouseId,
  filters,
  onOpen,
  onCreate,
}: {
  warehouseId?: string;
  filters?: ReactNode;
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  const { can } = usePermissions();
  const costs = can('actions.warehouseCosts');
  const [state, update] = usePageFilters({
    productionSearch: '', productionStatus: '', productionSort: 'desc', productionPage: '1',
    productionPeriod: 'all', productionFrom: '', productionTo: '', warehouse: '',
  });
  const period = useListPeriod('production');
  const sort = state.productionSort === 'asc' ? 'asc' : 'desc';
  const status = ['posted', 'reversed'].includes(state.productionStatus) ? state.productionStatus : undefined;
  const parsedPage = Number(state.productionPage);
  const pageSize = 50;
  const queryFilters = { warehouseId, search: state.productionSearch.trim().slice(0, 160) || undefined,
    from: period.range.dateFrom, to: period.range.dateTo, status, sort } as const;
  const query = useProductionJournal({ ...queryFilters,
    page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 1000000) : 1, pageSize });
  const rows = query.data?.rows ?? [];
  const totalRows = query.data?.totalRows ?? 0;
  const page = query.data?.page ?? 1;
  const lastPage = Math.ceil(totalRows / pageSize);
  const emptyLabel = state.productionSearch || status || period.active || warehouseId
    ? 'По выбранным условиям производств нет.' : 'Производств пока нет.';
  const [preference, savePreference] = useColumnPreference('warehouse-production');
  const [columnAnchor, setColumnAnchor] = useState<HTMLButtonElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const available = [
    { key: 'date', title: 'Дата', show: (batch: ProductionBatch) => <button type="button" className="text-left hover:underline" onClick={() => onOpen(batch.id)}>
      <time dateTime={batch.producedAt} title={formatDocumentDate(batch.producedAt)}>{formatDocumentListDate(batch.producedAt)}</time></button> },
    { key: 'warehouse', title: 'Склад', show: (batch: ProductionBatch) => batch.warehouseName ?? '—' },
    { key: 'products', title: 'Тех. карты и полуфабрикаты', show: (batch: ProductionBatch) => <button type="button" className="text-primary text-left" onClick={() => onOpen(batch.id)}>
      {batch.ingredientName}{batch.batchNumber && <span className="ml-2 text-xs text-text-muted">№ {batch.batchNumber}</span>}</button> },
    { key: 'quantity', title: 'Кол-во', show: (batch: ProductionBatch) => qty(batch.actualQuantity, unitLabel(batch.unit)), numeric: true },
    ...(costs ? [{ key: 'amount', title: 'Сумма', show: (batch: ProductionBatch) => batch.totalCost == null ? '—' : balanceMoney(batch.totalCost), numeric: true }] : []),
    { key: 'employee', title: 'Сотрудник', show: (batch: ProductionBatch) => batch.actorName ?? '—' },
    { key: 'comment', title: 'Комментарий', show: (batch: ProductionBatch) => batch.comment ?? '—' },
    { key: 'status', title: 'Статус', show: (batch: ProductionBatch) => batch.reversedAt ? 'Сторнирована' : 'Проведена' },
  ];
  const keys = available.map((field) => field.key);
  const defaults = keys.filter((key) => key !== 'comment' && key !== 'status');
  const selected = visibleWarehouseColumns(preference, defaults, keys);
  const byKey = new Map(available.map((field) => [field.key, field]));
  const fields = selected.map((key) => byKey.get(key)!);
  async function exportRegister() {
    setExportError('');
    setExporting(true);
    try { await downloadProductionRegister(queryFilters, selected); }
    catch (error) { setExportError(apiError(error)); }
    finally { setExporting(false); }
  }
  return (
    <div>
      <WorkspaceHeaderCount count={query.isSuccess ? totalRows : undefined} />
      <WorkspaceHeaderActions>
        <ColumnButton expanded={!!columnAnchor} onClick={(event) => setColumnAnchor(columnAnchor ? null : event.currentTarget)} />
        {can('actions.exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label="Экспорт"
          disabled={!totalRows || exporting} onClick={() => void exportRegister()} />}
        {can('actions.warehouseProduce') && <button type="button" className="btn-primary btn-md" onClick={onCreate}>Добавить</button>}
      </WorkspaceHeaderActions>
      {columnAnchor && <WarehouseColumnSettings anchor={columnAnchor} columns={selected} defaults={keys} resetColumns={defaults}
        label={(key) => byKey.get(key)!.title} onClose={() => setColumnAnchor(null)} onChange={(selection) =>
          savePreference(selection.join(',') === defaults.join(',') ? '' : selection.join(','))} />}
      {exportError && <p role="alert" className="mb-3 text-sm text-danger">{exportError}</p>}
      <div className="poster-toolbar print:hidden">
        <WarehouseFilters view="production" onClear={(patch) => update({ ...patch, productionPage: '1' })} filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: period.filter,
            clear: period.active ? { productionPeriod: 'all', productionFrom: '', productionTo: '' } : undefined },
          { key: 'warehouse', label: 'Склад', defaultVisible: true, control: filters, clear: warehouseId ? { warehouse: '' } : undefined },
          { key: 'status', label: 'Статус производства', defaultVisible: true, clear: status ? { productionStatus: '' } : undefined,
            control: <Select ariaLabel="Статус производства" className="poster-filter h-9 min-w-36" value={status ?? ''}
              onChange={(value) => update({ productionStatus: value, productionPage: '1' })}
              options={[{ value: '', label: 'Все статусы' }, { value: 'posted', label: 'Проведена' }, { value: 'reversed', label: 'Сторнирована' }]} /> },
        ]} />
        <WorkspaceSearch label="Поиск производства" value={state.productionSearch} onChange={(value) => update({ productionSearch: value, productionPage: '1' })} />
      </div>
      <QueryState pending={query.isPending} error={query.error}>
        <div className="warehouse-production-register-print hidden overflow-x-auto md:block print:block print:overflow-visible">
          <table className="poster-table w-full min-w-[780px] text-left text-sm print:min-w-0">
            <caption className="hidden text-left text-base font-semibold print:table-caption">
              Производства{lastPage > 1 && ` · Страница ${page} из ${lastPage}`}
            </caption>
            <thead>
              <tr>
                {fields.map((field) => field.title === 'Дата'
                  ? <th key={field.title} scope="col" aria-sort={sort === 'asc' ? 'ascending' : 'descending'}>
                    <button type="button" onClick={() => update({ productionSort: sort === 'asc' ? 'desc' : 'asc', productionPage: '1' })}>
                      Дата <span aria-hidden>{sort === 'asc' ? '↑' : '↓'}</span></button></th>
                  : <th key={field.title} scope="col" className={field.numeric ? 'text-right' : undefined}>{field.title}</th>)}
              </tr>
            </thead>
            <tbody>
              {!rows.length && (
                <tr>
                  <td colSpan={fields.length} className="py-12 text-center text-text-muted">
                    {emptyLabel}
                  </td>
                </tr>
              )}
              {rows.map((row) => <tr key={row.id}>{fields.map((field) => <td key={field.title}
                className={field.numeric ? 'whitespace-nowrap text-right tabular-nums' : 'break-words'}>{field.show(row)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-border md:hidden print:hidden">
          {rows.length > 0 && <button type="button" className="py-2 text-sm text-primary"
            onClick={() => update({ productionSort: sort === 'asc' ? 'desc' : 'asc', productionPage: '1' })}>
            {sort === 'asc' ? 'Сначала старые' : 'Сначала новые'}
          </button>}
          {rows.map((row) => <article key={row.id} className="py-3">
            {selected.includes('products') && <button type="button" className="font-medium text-primary" onClick={() => onOpen(row.id)}>{row.ingredientName}
              {row.batchNumber && <span className="ml-2 text-xs text-text-muted">№ {row.batchNumber}</span>}</button>}
            <dl className="poster-balance-mobile-values mt-2">{fields.filter(({ key }) => key !== 'products')
              .map((field) => <div key={field.title}><dt>{field.title}</dt><dd className="break-words">{field.show(row)}</dd></div>)}</dl>
          </article>)}
          {!rows.length && <p className="py-10 text-center text-sm text-text-muted">{emptyLabel}</p>}
        </div>
        {lastPage > 1 && <nav className="poster-balance-pagination print:hidden" aria-label="Страницы производства">
          <button type="button" disabled={page <= 1} onClick={() => update({ productionPage: String(page - 1) })}>Назад</button>
          <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalRows)} из {totalRows}</span>
          <button type="button" disabled={page >= lastPage} onClick={() => update({ productionPage: String(page + 1) })}>Вперёд</button>
        </nav>}
      </QueryState>
    </div>
  );
}

export function formatDocumentListDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const includeYear = warehouseDay(date).getUTCFullYear() !== warehouseDay().getUTCFullYear();
  const day = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek',
    ...(includeYear ? { year: 'numeric' } : {}) });
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bishkek' });
  return `${day}, ${time}`;
}
