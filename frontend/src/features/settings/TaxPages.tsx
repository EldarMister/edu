import { useId, useRef, useState, type FormEvent } from 'react';
import Decimal from 'decimal.js-light';
import { ColumnButton } from '@/features/admin/components/ColumnControl';
import { RowIconButton } from '@/features/admin/components/RowIconButton';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { taxRateLabel } from '@/lib/format';
import { printReport } from '@/lib/report-output';
import type { MenuTax, MenuTaxType } from '@/types';
import { IconTrash, IconExport, IconPrinter } from '../admin/components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '../admin/pages/WorkspaceHeader';
import { WorkspaceSearch } from '../admin/pages/WorkspaceSearch';
import { balanceMoney } from '../admin/pages/warehouse/balance-format';
import { useListPeriod } from '../admin/pages/warehouse/ListPeriodFilter';
import { visibleWarehouseColumns, WarehouseColumnSettings } from '../admin/pages/warehouse/WarehouseColumnSettings';
import { DocumentField, QueryState } from '../admin/pages/warehouse/WarehouseUi';
import { EditorPage } from '../admin/pages/warehouse/EditorPage';
import { useEditorRoute, usePageFilters } from '../admin/pages/warehouse/workspace-route';
import { downloadTaxes, TAX_DIRECTORY_ENDPOINT, TAX_REPORT_ENDPOINT, TAX_REPORT_LABELS, TAX_TYPE_LABELS,
  useTaxDirectory, useTaxMutations, useTaxReport, type TaxReportKind } from './taxes-api';

const labels = { name: 'Название', rate: 'Процент', type: 'Тип' } as const;
const defaultColumns = Object.keys(labels) as (keyof typeof labels)[];
const taxTypes = Object.entries(TAX_TYPE_LABELS).map(([value, label]) => ({ value, label }));
type PrintTable = { title: string; headers: string[]; rows: string[][]; caption?: string; totalRow?: string[] };

function parseRate(value: string) {
  const text = value.trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(text) && Number(text) <= 100 ? Number(text) : undefined;
}

function TaxTableActions({ endpoint, params, table, canExport }: {
  endpoint: string;
  params: Record<string, string | number | undefined>;
  table: PrintTable;
  canExport: boolean;
}) {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  async function exportTable() {
    if (exporting) return;
    setError('');
    setExporting(true);
    try { await downloadTaxes(endpoint, params, `${table.title}.xlsx`); }
    catch (failure) { setError(apiError(failure)); }
    finally { setExporting(false); }
  }
  return <>
    {canExport && <ToolButton icon={<IconExport aria-hidden="true" />} label={exporting ? 'Выгрузка…' : 'Экспорт'} disabled={exporting || !table.rows.length}
      onClick={() => void exportTable()} />}
    <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" disabled={!table.rows.length} onClick={() => {
      setError('');
      const printRows = table.totalRow ? [...table.rows, table.totalRow] : table.rows;
      if (!printReport(table.title, table.caption ?? '', table.headers, printRows)) {
        setError('Разрешите всплывающие окна для печати.');
      }
    }} />
    {error && <span role="alert" className="text-xs text-danger">{error}</span>}
  </>;
}

export function TaxesPage() {
  const { canEditSection } = usePermissions();
  const { editor, openEditor, closeEditor } = useEditorRoute();
  if (editor?.type !== 'tax') return <TaxDirectory onEdit={(id) => openEditor({ type: 'tax', id })} />;
  if (!canEditSection('settings')) return <EditorPage title="Налог" onClose={closeEditor}>
    <p role="status">Редактирование налогов недоступно для вашей роли.</p>
  </EditorPage>;
  return editor.id ? <TaxById key={editor.id} id={editor.id} onClose={closeEditor} />
    : <TaxEditor key="new" onClose={closeEditor} />;
}

function TaxById({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useTaxDirectory({});
  const tax = query.data?.find((rate) => rate.id === id);
  if (tax) return <TaxEditor tax={tax} onClose={onClose} />;
  return <EditorPage title="Редактирование налога" onClose={onClose}>
    <QueryState pending={query.isPending} error={query.error}><p role="status">Налог не найден.</p></QueryState>
  </EditorPage>;
}

function TaxDirectory({ onEdit }: { onEdit: (id?: string) => void }) {
  const { canAction, canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const [filters, setFilters] = usePageFilters({ search: '', type: '', sortBy: 'name', sort: 'asc', taxColumns: '' });
  const queryParams = { search: filters.search.trim() || undefined, type: filters.type || undefined,
    sortBy: filters.sortBy === 'rate' ? 'rate' : 'name', sort: filters.sort === 'desc' ? 'desc' : 'asc' };
  const list = useTaxDirectory(queryParams);
  const taxes = list.data ?? [];
  const [savedColumns, saveColumns] = useColumnPreference('settings-taxes');
  const columns = visibleWarehouseColumns(filters.taxColumns || savedColumns, defaultColumns);
  const [columnsOpen, setColumnsOpen] = useState<HTMLButtonElement | null>(null);
  const [toDelete, setToDelete] = useState<MenuTax | null>(null);
  const { remove } = useTaxMutations();
  const text = (tax: MenuTax) => ({ name: tax.name, rate: taxRateLabel(tax.rate), type: TAX_TYPE_LABELS[tax.type] });
  const visible = taxes;
  const table = { title: 'Налоги', headers: columns.map((key) => labels[key]),
    rows: visible.map((tax) => { const values = text(tax); return columns.map((key) => values[key]); }) };
  const filtered = Boolean(filters.search || filters.type);
  return <div className="space-y-3">
    <WorkspaceHeaderCount count={list.isSuccess ? visible.length : undefined} />
    <WorkspaceHeaderActions>
      <ColumnButton expanded={!!columnsOpen} onClick={(event) => setColumnsOpen(columnsOpen ? null : event.currentTarget)} />
      <TaxTableActions endpoint={TAX_DIRECTORY_ENDPOINT} params={{ ...queryParams, columns: columns.join(',') }}
        table={table} canExport={canAction('exportReports')} />
      {editable && <button type="button" className="btn-primary btn-md" onClick={() => onEdit()}>Добавить</button>}
    </WorkspaceHeaderActions>
    <div className="poster-toolbar">
      <WorkspaceSearch label="Поиск налогов" value={filters.search} onChange={(search) => setFilters({ search: search.slice(0, 80) })} />
      <Select ariaLabel="Тип налога" className="poster-filter w-auto gap-2" value={filters.type}
        options={[{ value: '', label: 'Тип' }, ...taxTypes]} onChange={(type) => setFilters({ type })} />
      {filtered && <button type="button" className="text-sm text-primary"
        onClick={() => setFilters({ search: '', type: '' })}>Сбросить</button>}
    </div>
    <QueryState pending={list.isPending} error={list.error}>
      <div className="overflow-x-auto">
        <table className="poster-table poster-directory-table w-full min-w-[340px]">
          <thead><tr>
            {columns.map((key) => {
              const active = queryParams.sortBy === key;
              const ascending = queryParams.sort === 'asc';
              return <th key={key} scope="col" aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}>
                {key === 'type' ? labels[key] : <button type="button" className="flex items-center gap-2"
                  onClick={() => setFilters({ sortBy: key, sort: active && ascending ? 'desc' : 'asc' })}>
                  {labels[key]} <span aria-hidden>{active ? (ascending ? '↑' : '↓') : '↕'}</span>
                </button>}
              </th>;
            })}
            {editable && <th scope="col"><span className="sr-only">Действия</span></th>}
          </tr></thead>
          <tbody>{visible.map((tax) => {
            const values = text(tax);
            return <tr key={tax.id}>
              {columns.map((key) => <td key={key}>{values[key]}</td>)}
              {editable && <td className="w-24"><div className="flex justify-end gap-2">
                <RowIconButton icon="edit" label={`Редактировать налог «${tax.name}»`} onClick={() => onEdit(tax.id)} />
                <button type="button" className="rounded-lg p-2 text-text-muted hover:bg-background hover:text-danger"
                  aria-label={`Удалить налог «${tax.name}»`} onClick={() => { remove.reset(); setToDelete(tax); }}><IconTrash className="h-4 w-4" /></button>
              </div></td>}
            </tr>;
          })}</tbody>
        </table>
        {!visible.length && <p role="status" className="py-10 text-center text-sm text-text-muted">
          {filtered ? 'Нет налогов по выбранным условиям' : 'Налоговых ставок пока нет'}
        </p>}
      </div>
    </QueryState>
    {columnsOpen && <WarehouseColumnSettings anchor={columnsOpen} columns={columns} defaults={defaultColumns} label={(key) => labels[key]}
      onClose={() => setColumnsOpen(null)} onChange={(selection) => {
        const value = selection.join(',') === defaultColumns.join(',') ? '' : selection.join(',');
        saveColumns(value);
        setFilters({ taxColumns: value });
      }} />}
    {toDelete && <Modal open title="Удаление налога" onClose={() => !remove.isPending && setToDelete(null)}
      footer={<div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary btn-md" disabled={remove.isPending} onClick={() => setToDelete(null)}>Отмена</button>
        <button type="button" className="btn-danger btn-md" disabled={remove.isPending}
          onClick={() => remove.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })}>Удалить</button>
      </div>}>
      <p>Удалить налог «{toDelete.name}»?</p>
      {remove.error && <p role="alert" className="mt-2 text-sm text-danger">{apiError(remove.error)}</p>}
    </Modal>}
  </div>;
}

function TaxEditor({ tax, onClose }: { tax?: MenuTax; onClose: () => void }) {
  const id = useId();
  const { save } = useTaxMutations();
  const [name, setName] = useState(tax?.name ?? '');
  const [rate, setRate] = useState(tax ? String(tax.rate) : '');
  const initialType = tax?.type ?? 'turnover';
  const [type, setType] = useState<MenuTaxType>(initialType);
  const submitting = useRef(false);
  const percent = parseRate(rate);
  const dirty = name !== (tax?.name ?? '') || rate !== (tax ? String(tax.rate) : '') || type !== initialType;
  const { markSaved } = useEditorDirty(dirty, saveTax);
  const close = () => {
    if (!submitting.current) onClose();
  };

  async function saveTax() {
    if (!name.trim() || percent === undefined || submitting.current) return false;
    submitting.current = true;
    try {
      await save.mutateAsync({ id: tax?.id, name: name.trim(), rate: percent, type });
      markSaved();
      return true;
    } catch {
      return false;
    } finally {
      submitting.current = false;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void saveTax().then((saved) => { if (saved) onClose(); });
  }
  return <EditorPage title={tax ? 'Редактирование налога' : 'Добавление налога'} onClose={close}
    footer={<div className="flex flex-wrap gap-3">
      <button type="submit" form={id} className="btn-primary btn-md" disabled={!name.trim() || percent === undefined || save.isPending}>Сохранить</button>
      <button type="button" className="btn-ghost btn-md" onClick={close} disabled={save.isPending}>Отмена</button>
    </div>}>
    <form id={id} onSubmit={submit}>
      <fieldset disabled={save.isPending} className="grid gap-4 py-3 text-sm">
        <DocumentField label="Название"><input className="input w-full" required maxLength={80} value={name}
          onChange={(event) => setName(event.target.value)} /></DocumentField>
        <DocumentField label="Процент">
          <span className="poster-number-unit"><input aria-label="Процент" className="input" inputMode="decimal" required maxLength={6} value={rate}
            aria-invalid={Boolean(rate && percent === undefined)} onChange={(event) => setRate(event.target.value)} /><span>%</span></span>
          {rate && percent === undefined && <span role="alert" className="mt-1 block text-danger">Укажите процент от 0 до 100 с точностью до двух знаков.</span>}
        </DocumentField>
        <DocumentField label="Тип">
          <Select ariaLabel="Тип налога" value={type} options={taxTypes} disabled={save.isPending} onChange={(value) => setType(value as MenuTaxType)} />
          <span className="mt-2 block text-text-muted">
            {type === 'vat' ? 'НДС выделяется из цены продажи с учётом скидки.' : 'Налог считается от суммы продажи с учётом скидки.'}
          </span>
        </DocumentField>
      </fieldset>
      {save.error && <p role="alert" className="mt-2 text-sm text-danger">{apiError(save.error)}</p>}
    </form>
  </EditorPage>;
}

const reportHeaders = ['Название', 'Процент', 'Тип', 'Операция', 'Сумма продаж', 'Сумма налога'];
const sortable = ['name', 'rate', null, null, 'salesAmount', 'amount'] as const;
const allOperations = 'Все операции';
const totalLabel = 'Итого по строкам отчёта';
const printDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });

function taxReportPeriod(from?: string, to?: string) {
  if (!from || !to) return 'За всё время';
  const start = printDate.format(new Date(`${from}T00:00:00Z`));
  return from === to ? start : `${start} — ${printDate.format(new Date(`${to}T00:00:00Z`))}`;
}

export function TaxReportPage() {
  const { canAction } = usePermissions();
  // The same period as every other statistics report, so it stays when switching reports.
  const period = useListPeriod('stats', 'week');
  const [filters, update] = usePageFilters({ search: '', kind: '', sort: 'name', direction: 'asc' });
  const search = filters.search.slice(0, 80).trim();
  const params = { from: period.range.dateFrom, to: period.range.dateTo, search: search || undefined,
    kind: filters.kind || undefined, sort: filters.sort, direction: filters.direction };
  const query = useTaxReport(params);
  const rows = query.data ?? [];
  let salesTotal = new Decimal(0);
  let taxTotal = new Decimal(0);
  for (const row of rows) {
    salesTotal = salesTotal.plus(row.salesAmount);
    taxTotal = taxTotal.plus(row.amount);
  }
  const totals = rows.length ? [balanceMoney(salesTotal.toNumber()), balanceMoney(taxTotal.toNumber())] : undefined;
  const operation = TAX_REPORT_LABELS[filters.kind as TaxReportKind] ?? allOperations;
  const printFilters = [taxReportPeriod(params.from, params.to), operation, search && `Поиск «${search}»`].filter(Boolean).join(' · ');
  const table: PrintTable = {
    title: 'Налоги с продаж',
    headers: reportHeaders,
    caption: totals && printFilters,
    rows: rows.map((row) => [row.name, row.rate == null ? '—' : taxRateLabel(row.rate), row.type == null ? '—' : TAX_TYPE_LABELS[row.type],
      row.kind === 'all' ? allOperations : TAX_REPORT_LABELS[row.operation ?? row.kind],
      balanceMoney(Number(row.salesAmount)), balanceMoney(Number(row.amount))]),
    totalRow: totals && [totalLabel, '', '', '', ...totals],
  };
  return <div className="poster-report-surface">
    <WorkspaceHeaderCount count={query.isSuccess ? rows.length : undefined} />
    <WorkspaceHeaderActions>
      <TaxTableActions endpoint={TAX_REPORT_ENDPOINT} params={params} table={table} canExport={canAction('exportReports')} />
      {period.filter}
    </WorkspaceHeaderActions>
    <div className="poster-toolbar">
      <WorkspaceSearch label="Поиск в налоговом отчёте" value={filters.search}
        onChange={(value) => update({ search: value.slice(0, 80) })} />
      <Select ariaLabel="Операции с налогом" className="w-auto" value={filters.kind} onChange={(kind) => update({ kind })}
        options={[{ value: '', label: allOperations }, ...Object.entries(TAX_REPORT_LABELS).map(([value, label]) => ({ value, label }))]} />
    </div>
    <QueryState pending={query.isPending} error={query.error}>
      <div className="overflow-x-auto">
        <table className="poster-table poster-register-table w-full min-w-[720px] text-sm">
          <thead><tr>{reportHeaders.map((label, index) => {
            const key = sortable[index];
            const active = key === filters.sort;
            return <th key={label} scope="col" className={index >= 4 ? 'text-right' : 'text-left'}
              aria-sort={active ? filters.direction === 'desc' ? 'descending' : 'ascending' : undefined}>
              {key ? <button type="button" onClick={() => update({ sort: key, direction: active && filters.direction === 'asc' ? 'desc' : 'asc' })}>
                {label}{active && <span aria-hidden> {filters.direction === 'desc' ? '↓' : '↑'}</span>}
              </button> : label}
            </th>;
          })}</tr></thead>
          <tbody>{table.rows.map((cells, index) => <tr key={JSON.stringify(rows[index])}>
            {cells.map((value, column) => <td key={column} className={column >= 4 ? 'text-right tabular-nums' : undefined}>{value}</td>)}
          </tr>)}</tbody>
          {totals && <tfoot className="font-semibold text-text-primary"><tr>
            <th scope="row" colSpan={4} className="!border-b-0 !px-4 text-left !font-semibold">{totalLabel}</th>
            <td className="!px-4 text-right tabular-nums">{totals[0]}</td>
            <td className="!px-4 text-right tabular-nums">{totals[1]}</td>
          </tr></tfoot>}
        </table>
        {!rows.length && <p role="status" className="py-10 text-center text-sm text-text-muted">
          {search || filters.kind ? 'Нет операций по заданным фильтрам' : 'За этот период нет операций с налогом'}
        </p>}
      </div>
    </QueryState>
  </div>;
}
