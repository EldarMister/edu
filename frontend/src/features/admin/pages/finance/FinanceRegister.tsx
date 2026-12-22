import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { useState, type ReactNode } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { IconPrinter, IconExport } from '../../components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { ColumnButton } from '../../components/ColumnControl';
import { WarehouseColumnSettings } from '../warehouse/WarehouseColumnSettings';
import './finance-register.css';

export interface RegisterColumn {
  key: string;
  label: string;
  width?: string | number;
  numeric?: boolean;
  sort?: { ascending?: boolean; toggle: () => void };
}

interface Cell {
  value: string | number | null;
  display?: ReactNode;
}

interface RegisterRow {
  id: string;
  values: Record<string, Cell>;
  action?: ReactNode;
}

type Output = (string | number | null)[][];

export function downloadRegister(title: string, output: Output) {
  const csv = output.map((row) => row.map((value) => {
    if (typeof value === 'number') return value.toFixed(2).replace('.', ',');
    const text = value ?? '';
    const safe = /^[=+\-@]/.test(text.trimStart()) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = title + '.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printRegister(title: string, output: Output) {
  const popup = window.open('', '_blank', 'width=1000,height=730');
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = 'body{font:13px system-ui;margin:24px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px;border-bottom:1px solid #aaa}th{font-weight:600}';
  doc.head.append(style);
  const heading = doc.createElement('h1');
  heading.textContent = title;
  const table = doc.createElement('table');
  const head = table.createTHead();
  const body = table.createTBody();
  output.forEach((values, index) => {
    const row = (index ? body : head).insertRow();
    values.forEach((value) => {
      const cell = doc.createElement(index ? 'td' : 'th');
      if (index === 0) cell.setAttribute('scope', 'col');
      cell.textContent = typeof value === 'number' ? value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value ?? '';
      row.append(cell);
    });
  });
  doc.body.append(heading, table);
  popup.addEventListener('afterprint', () => popup.close(), { once: true });
  popup.focus();
  popup.print();
  return true;
}

export function FinanceRegister({
  title, columns, rows, filters, tools, empty, totals, defaultColumns, columnPreference, reportActions = true, exportXlsx, period, notice, limit,
}: {
  title: string;
  columns: RegisterColumn[];
  rows: RegisterRow[];
  filters: ReactNode;
  tools?: ReactNode;
  empty: string;
  totals?: Record<string, Cell>;
  defaultColumns?: string[];
  columnPreference?: string;
  reportActions?: boolean;
  exportXlsx?: (visible: RegisterColumn[]) => Promise<void>;
  /** The period picker: it goes to the page header, as on every report page. */
  period?: ReactNode;
  /** A line about the page state (e.g. an open cash shift), shown inside the surface above the table. */
  notice?: ReactNode;
  /** Rows shown at once in a long list, the rest by a button; the export and print take them all. */
  limit?: number;
}) {
  const [selection, setSelection] = useColumnPreference(columnPreference ?? title);
  const [showColumns, setShowColumns] = useState<HTMLButtonElement | null>(null);
  const [printError, setPrintError] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [pages, setPages] = useState(1);
  const shown = limit ? rows.slice(0, limit * pages) : rows;
  const { canAction } = usePermissions();
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const keys = columns.map(({ key }) => key);
  const selectedKeys = selection ? [...new Set(selection.split(','))].filter((key) => byKey.has(key)) : [];
  const visible = (selectedKeys.length ? selectedKeys : defaultColumns ?? keys).flatMap((key) => {
    const column = byKey.get(key);
    return column ? [column] : [];
  });
  const showActions = rows.some(({ action }) => !!action);
  const actionWidth = showActions ? 84 : 0;
  const columnWidth = visible.reduce((total, { width }) => total + (typeof width === 'number' ? width : 0), 0);
  const minWidth = columnWidth ? Math.max(660, columnWidth + actionWidth) : undefined;
  const output = () => [
    visible.map(({ label }) => label),
    ...rows.map(({ values }) => visible.map(({ key }) => values[key]?.value ?? null)),
    ...(totals ? [visible.map(({ key }) => totals[key]?.value ?? null)] : []),
  ];

  return <section className="finance-register poster-register-surface" aria-label={title}>
    {filters && <div className="poster-toolbar print:hidden">
      <div className="finance-register-filters">{filters}</div>
    </div>}
    {notice}
    <WorkspaceHeaderActions>
      {defaultColumns && <ColumnButton expanded={!!showColumns} onClick={(event) => setShowColumns(showColumns ? null : event.currentTarget)} />}
      {reportActions && <>
        {/* One export button, as in Poster: Excel when the page has a workbook, otherwise a table file. */}
        {canAction('exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label={exportXlsx ? 'Экспорт в Excel' : 'Экспорт'}
          disabled={exporting || !rows.length} onClick={exportXlsx ? async () => {
            setExporting(true);
            setExportError('');
            try { await exportXlsx(visible); }
            catch (error) { setExportError(apiError(error)); }
            finally { setExporting(false); }
          } : () => downloadRegister(title, output())} />}
        <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" disabled={!rows.length} onClick={() => setPrintError(!printRegister(title, output()))} />
      </>}
      {period}
      {tools}
    </WorkspaceHeaderActions>
    {printError && <p className="px-4 py-2 text-sm text-danger" role="alert">Разрешите всплывающие окна для печати отчёта.</p>}
    {exportError && <p className="px-4 py-2 text-sm text-danger" role="alert">{exportError}</p>}
    <div className="finance-register-scroll" tabIndex={0} role="region" aria-label="Таблица">
      <table className="finance-register-table poster-register-table" style={{ minWidth }}>
        <colgroup>
          {visible.map(({ key, width }) => <col key={key} style={{ width }} />)}
          {showActions && <col style={{ width: actionWidth }} />}
        </colgroup>
        <thead><tr>
          {visible.map(({ key, label, numeric, sort }) => <th scope="col" key={key} className={numeric ? 'finance-register-number text-right' : undefined}
            aria-sort={sort?.ascending == null ? undefined : sort.ascending ? 'ascending' : 'descending'}>
            {sort ? <button type="button" className="finance-register-sort" onClick={sort.toggle}>
              {label}<span aria-hidden="true">{sort.ascending == null ? '↕' : sort.ascending ? '▴' : '▾'}</span>
            </button> : label}
          </th>)}
          {showActions && <th scope="col"><span className="sr-only">Действия</span></th>}
        </tr></thead>
        <tbody>
          {shown.map(({ id, values, action }) => <tr key={id}>
            {visible.map(({ key, numeric }) => <td key={key} className={numeric ? 'finance-register-number' : undefined}>
              {values[key]?.display ?? values[key]?.value ?? '—'}
            </td>)}
            {showActions && <td className="finance-register-action">{action}</td>}
          </tr>)}
          {!rows.length && <tr><td className="finance-register-empty" colSpan={visible.length}>{empty}</td></tr>}
        </tbody>
        {totals && rows.length > 0 && <tfoot><tr>
          {visible.map(({ key, numeric }) => <td key={key} className={numeric ? 'finance-register-number' : undefined}>
            {totals[key]?.display ?? totals[key]?.value}
          </td>)}
          {showActions && <td />}
        </tr></tfoot>}
      </table>
    </div>
    {shown.length < rows.length && <button type="button" className="btn-secondary btn-md mx-auto my-4 block print:hidden" onClick={() => setPages(pages + 1)}>
      Показать ещё {Math.min(limit ?? 0, rows.length - shown.length)} из {rows.length - shown.length}
    </button>}
    {showColumns && defaultColumns && <WarehouseColumnSettings anchor={showColumns} columns={visible.map(({ key }) => key)} defaults={keys} resetColumns={defaultColumns}
      label={(key) => byKey.get(key)?.label ?? key}
      onClose={() => setShowColumns(null)}
      onChange={(selected) => { setSelection(selected.join(',')); }} />}
  </section>;
}
