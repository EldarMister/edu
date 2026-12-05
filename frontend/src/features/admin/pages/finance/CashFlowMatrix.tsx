import { ColumnCheckbox, ColumnPopover } from '../../components/ColumnPopover';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { printReport } from '@/lib/report-output';
import { apiError } from '@/lib/api';
import { IconPrinter, IconExport } from '../../components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { ColumnButton } from '../../components/ColumnControl';
import type { CashFlow, FinanceAccount, FinanceCategory, FinanceEntry } from './api';
import { cashFlowForExport } from './api';
import { buildCashFlowTable, cashFlowRows, flowCell, flowRatio, type FlowColumn, type FlowLine, type FlowMovement } from './cash-flow-table';
import { downloadWarehouseWorkbook } from '../warehouse/stock-documents-api';
import { downloadRegister } from './FinanceRegister';
import './cash-flow-table.css';

const money = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeZone: 'Asia/Bishkek' });
const types = [{ label: 'карта', type: 'noncash' }, { label: 'наличн.', type: 'cash' }] as const;
const summaryMeasures = [
  { id: 'opening', label: 'На начало периода' },
  { id: 'income', label: 'Поступления' },
  { id: 'expense', label: 'Расходы' },
  { id: 'closing', label: 'На конец периода' },
] as const;

type Detail = { key: string; label: string; trigger: HTMLButtonElement; movements: FlowMovement[] };

export function CashFlowMatrix({ flow, accounts, categories, entries, from, to, selectedAccounts, setAccounts, period }: {
  flow: CashFlow; accounts: FinanceAccount[]; categories: FinanceCategory[]; entries: FinanceEntry[];
  from: string; to: string; selectedAccounts: string; setAccounts: (value: string) => void; period: ReactNode;
}) {
  const { canAction } = usePermissions();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [columnAnchor, setColumnAnchor] = useState<HTMLButtonElement | null>(null);
  const [printError, setPrintError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [savedColumns, saveColumns] = useColumnPreference('finance-cash-flow');
  const [savedPeriods, savePeriods] = useColumnPreference('finance-cash-flow-periods');
  const extraColumns = savedColumns.split(',').filter(Boolean);
  const showAmounts = extraColumns.includes('amounts');
  const showPercent = extraColumns.includes('percent');

  function toggleColumn(key: string, checked: boolean) {
    saveColumns((checked ? [...extraColumns, key] : extraColumns.filter((column) => column !== key)).join(','));
  }
  const scope = useMemo(() => new Set(selectedAccounts.split(',').filter(Boolean)), [selectedAccounts]);
  const includedAccounts = useMemo(() => !scope.size ? accounts : accounts.filter(({ id }) => scope.has(id)), [accounts, scope]);
  const { periods, lines, byAccount } = useMemo(
    () => buildCashFlowTable(flow, includedAccounts, categories, entries, from, to),
    [flow, includedAccounts, categories, entries, from, to],
  );
  const savedPeriodKeys = savedPeriods.split(',').filter(Boolean);
  const monthsByKey = new Map(periods.filter(({ key }) => key !== 'total').map((month) => [month.key, month]));
  const monthKeys = [...new Set([...savedPeriodKeys, ...monthsByKey.keys()])].filter((key) => monthsByKey.has(key));
  const orderedMonths = monthKeys.map((key) => monthsByKey.get(key)!);
  const totalPeriod = periods.find(({ key }) => key === 'total');
  const orderedPeriods = totalPeriod ? [...orderedMonths, totalPeriod] : orderedMonths;
  const scopeLabel = scope.size ? includedAccounts.map(({ name }) => name).join(', ') : 'Все счета';
  const columns = orderedPeriods.flatMap((bucket): FlowColumn[] => [
    { id: bucket.key, label: showAmounts || showPercent ? bucket.shortLabel + ', всего' : bucket.label, period: bucket },
    ...(showAmounts ? types.map(({ label, type }) =>
      ({ id: bucket.key + ':' + type, label: bucket.shortLabel + ', ' + label, period: bucket, type })) : []),
    ...(showPercent ? types.map(({ label, type }) =>
      ({ id: bucket.key + ':' + type + ':%', label: bucket.shortLabel + ', ' + label + ' %', period: bucket, type, percent: true })) : []),
  ]);
  const totalColumn = columns.find(({ id }) => id === 'total');
  const netLine = lines.find(({ measure }) => measure === 'net');

  function moveMonth(index: number, offset: number) {
    const keys = [...monthKeys];
    const [key] = keys.splice(index, 1);
    keys.splice(index + offset, 0, key);
    savePeriods([...keys, ...savedPeriodKeys.filter((key) => !monthsByKey.has(key))].join(','));
  }

  function toggle(id: string) {
    setExpanded((list) => list.includes(id) ? list.filter((key) => key !== id) : [...list, id]);
  }

  function toPercent(line: FlowLine, column: FlowColumn, cents: number) {
    const ratio = flowRatio(line, column, cents, byAccount);
    return ratio == null ? '—' : percent.format(ratio);
  }

  function outputReport(format: 'csv' | 'print') {
    const headings = ['Статья', ...columns.map(({ label }) => label)];
    const rows = cashFlowRows(lines, columns, byAccount).map((row) => row.map((value, index) =>
      value == null ? '—' : typeof value === 'number' && columns[index - 1]?.percent ? percent.format(value) : value));
    if (format === 'csv') {
      downloadRegister('Движение денег ' + from + ' — ' + to, [
        ['Движение денег', scopeLabel, from, to], headings, ...rows,
      ]);
      return;
    }
    setPrintError(!printReport('Движение денег', scopeLabel + ' · ' + from + ' — ' + to, headings,
      rows.map((row) => row.map((value) => typeof value === 'number' ? money.format(value) : value))));
  }

  async function exportXlsx() {
    setExporting(true);
    setExportError('');
    try {
      const [data, { cashFlowWorkbook }] = await Promise.all([cashFlowForExport(from, to, selectedAccounts), import('./cash-flow-workbook')]);
      if (!data.flow) throw new Error('Отчёт недоступен.');
      const accounts = data.accounts.filter(({ id }) => !scope.size || scope.has(id));
      const fresh = buildCashFlowTable(data.flow, accounts, data.categories, data.entries, from, to);
      const periods = new Map(fresh.periods.map((period) => [period.key, period]));
      const selectedColumns = columns.map((column) => ({ ...column, period: periods.get(column.period.key)! }));
      const blob = cashFlowWorkbook(fresh.lines, selectedColumns, fresh.byAccount);
      downloadWarehouseWorkbook(blob, `Движение денег ${from} — ${to}.xlsx`);
    } catch (error) { setExportError(apiError(error)); }
    finally { setExporting(false); }
  }

  function renderRows(visible: FlowLine[], prefix = '', depth = 0): ReactNode[] {
    return visible.flatMap((line) => {
      const id = prefix + '/' + line.id;
      const isExpanded = expanded.includes(id);
      return [
        <tr key={id} className={depth === 0 ? 'cash-flow-total' : undefined}>
          <th scope="row" className="cash-flow-label" style={{ paddingLeft: 12 + depth * 17 }}>
            {line.children?.length ? <button type="button" aria-expanded={isExpanded} onClick={() => toggle(id)}>
              <span aria-hidden="true">{isExpanded ? '▾' : '▸'}</span>{line.label}
            </button> : <span>{line.label}</span>}
          </th>
          {columns.map((column) => {
            const { cents, movements } = flowCell(line, column, byAccount);
            const value = column.percent ? toPercent(line, column, cents) : money.format(cents / 100);
            const cell = id + ':' + column.id;
            return <td key={column.id} className={column === totalColumn ? 'cash-flow-period-total' : undefined}>
              {movements.length && !column.percent ? <button type="button" className="cash-flow-amount"
                aria-label={line.label + ', ' + column.label + ', ' + value}
                aria-haspopup="dialog" aria-expanded={detail?.key === cell}
                onClick={(event) => setDetail({ key: cell, label: line.label + ' · ' + column.label, trigger: event.currentTarget, movements })}>
                {value} <span aria-hidden="true">▾</span>
              </button> : <span className="cash-flow-static">{value}</span>}
            </td>;
          })}
        </tr>,
        ...(isExpanded ? renderRows(line.children ?? [], id, depth + 1) : []),
      ];
    });
  }

  return <section className="cash-flow-report min-w-0 space-y-3">
    {totalColumn && <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card md:grid-cols-4"
      aria-label="Итоги за период">
      {summaryMeasures.map(({ id, label }) => {
        const line = lines.find((row) => row.id === id);
        const cents = line ? flowCell(line, totalColumn, byAccount).cents : 0;
        return <div key={id}
          className="min-w-0 border-border px-4 py-3 even:border-l max-md:[&:nth-child(n+3)]:border-t md:border-l md:first:border-l-0">
          <dt className="text-sm text-text-muted">{label}</dt>
          <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-text-primary sm:text-xl">{money.format(cents / 100)} с</dd>
        </div>;
      })}
    </dl>}
    <WorkspaceHeaderActions>
      {(flow.accountOpening || orderedMonths.length > 1) && <>
        <ColumnButton expanded={!!columnAnchor} onClick={(event) => setColumnAnchor(columnAnchor ? null : event.currentTarget)} />
        {columnAnchor && <ColumnPopover anchor={columnAnchor} onClose={() => setColumnAnchor(null)}
          onReset={() => { saveColumns(''); savePeriods(''); }}>
          {flow.accountOpening && <>
            <ColumnCheckbox checked={showAmounts} onChange={(checked) => toggleColumn('amounts', checked)}>Карта и наличные, деньги</ColumnCheckbox>
            <ColumnCheckbox checked={showPercent} onChange={(checked) => toggleColumn('percent', checked)}>Карта и наличные, %</ColumnCheckbox>
          </>}
          {orderedMonths.length > 1 && <div className="border-t border-border px-2 py-2">
            <p className="mb-1 text-sm font-medium">Порядок месяцев</p>
            <ul className="max-h-52 overflow-y-auto divide-y divide-border">
              {orderedMonths.map(({ key, label }, index) => <li key={key} className="flex items-center gap-1 py-1 text-sm">
                <span className="min-w-0 flex-1">{label}</span>
                <button type="button" className="h-7 w-7 rounded border border-border disabled:opacity-30"
                  aria-label={`Сдвинуть «${label}» влево`} disabled={index === 0} onClick={() => moveMonth(index, -1)}>↑</button>
                <button type="button" className="h-7 w-7 rounded border border-border disabled:opacity-30"
                  aria-label={`Сдвинуть «${label}» вправо`} disabled={index === orderedMonths.length - 1} onClick={() => moveMonth(index, 1)}>↓</button>
              </li>)}
            </ul>
          </div>}
        </ColumnPopover>}
      </>}
      {canAction('exportReports') && <>
        <ToolButton icon={<span aria-hidden="true" className="text-xs font-semibold">XLSX</span>}
          label="Экспорт в Excel" disabled={exporting} onClick={() => void exportXlsx()} />
        <ToolButton icon={<IconExport aria-hidden="true" />} label="Экспорт CSV" onClick={() => outputReport('csv')} />
      </>}
      <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" onClick={() => outputReport('print')} />
    </WorkspaceHeaderActions>
    <div className="cash-flow-card min-w-0 rounded-xl border border-border bg-card">
      <div className="cash-flow-toolbar">
        <div className="cash-flow-filters">
          <CashFlowAccountFilter accounts={accounts} selected={scope} onChange={(value) => {
            setDetail(null);
            setAccounts(value);
          }} />
          {period}
        </div>
      </div>
      {printError && <p role="alert" className="border-b border-border px-4 py-2 text-sm text-danger">
        Разрешите всплывающие окна, чтобы распечатать отчёт
      </p>}
      {exportError && <p role="alert" className="border-b border-border px-4 py-2 text-sm text-danger">{exportError}</p>}
      <div className="cash-flow-scroll" tabIndex={0} role="region" aria-label="Движение денег по месяцам">
        <table className="cash-flow-grid">
          <thead><tr>
            <th scope="col" className="cash-flow-label">Статья</th>
            {columns.map((column) => <th key={column.id} scope="col" className={column === totalColumn ? 'cash-flow-period-total' : undefined}>
              {column.label}
            </th>)}
          </tr></thead>
          <tbody>{renderRows(lines.filter((line) => line !== netLine))}</tbody>
          {netLine && <tfoot>{renderRows([netLine])}</tfoot>}
        </table>
      </div>
    </div>
    {detail && <CashFlowDetail detail={detail} accounts={byAccount} close={() => setDetail(null)} />}
  </section>;
}

function CashFlowAccountFilter({ accounts, selected, onChange }: {
  accounts: FinanceAccount[]; selected: Set<string>; onChange: (value: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState(selected);
  const menu = useRef<HTMLDetailsElement>(null);
  const chosen = accounts.filter(({ id }) => selected.has(id));
  const caption = chosen.length === 1 ? chosen[0].name : chosen.length > 1 ? 'Счета · ' + chosen.length : 'Счёт';
  const filtered = accounts.filter(({ name }) => name.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));
  return <details ref={menu} className="cash-flow-column-menu cash-flow-account-filter" onToggle={(event) => {
    if (event.currentTarget.open) {
      setSearch('');
      setDraft(new Set(selected));
    }
  }}>
    <summary className="btn-secondary btn-md" aria-label="Счёт"><span className="truncate">{caption}</span> <span aria-hidden="true">▾</span></summary>
    <div>
      <div className="cash-flow-filter-actions">
        <button type="button" className="text-primary" onClick={() => setDraft(new Set(accounts.map(({ id }) => id)))}>Выбрать все</button>
        <button type="button" className="text-primary" onClick={() => setDraft(new Set())}>Очистить</button>
      </div>
      <input className="input w-full" aria-label="Поиск счёта" placeholder="Поиск…" value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="cash-flow-account-options">
        {filtered.map(({ id, name }) => <label key={id}><input type="checkbox" checked={draft.has(id)} onChange={() => setDraft((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        })} /> {name}</label>)}
        {!filtered.length && <p className="p-2 text-sm text-text-muted">Счета не найдены</p>}
      </div>
      <button type="button" className="btn-primary btn-md w-full" onClick={() => {
        onChange(draft.size === accounts.length ? '' : [...draft].sort().join(','));
        menu.current?.removeAttribute('open');
      }}>Применить</button>
    </div>
  </details>;
}

function CashFlowDetail({ detail, accounts, close }: { detail: Detail; accounts: Map<string, FinanceAccount>; close: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const popup = panel.current;
    if (!popup) return;
    const { bottom, top, right } = detail.trigger.getBoundingClientRect();
    const below = window.innerHeight - bottom - 8;
    const above = top - 8;
    const placeAbove = below < popup.offsetHeight + 4 && above > below;
    const space = (placeAbove ? above : below) - 4;
    popup.style.maxHeight = Math.max(96, space) + 'px';
    popup.style.left = Math.max(8, Math.min(right - popup.offsetWidth, window.innerWidth - popup.offsetWidth - 8)) + 'px';
    popup.style.top = Math.max(8, placeAbove ? top - popup.offsetHeight - 4 : bottom + 4) + 'px';
    popup.querySelector('button')?.focus({ preventScroll: true });
  }, [detail]);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !detail.trigger.contains(event.target)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      detail.trigger.focus({ preventScroll: true });
    }
    function onScroll(event: Event) {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) close();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [close, detail]);

  return createPortal(<div ref={panel} className="cash-flow-detail" role="dialog" aria-label={detail.label}>
    <button type="button" aria-label="Закрыть операции" className="cash-flow-close" onClick={() => {
      close();
      detail.trigger.focus({ preventScroll: true });
    }}>×</button>
    <table>
      <thead><tr>{['Дата', 'Категория', 'Комментарий', 'Сумма', 'Счёт'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{[...detail.movements].sort((a, b) => b.at.localeCompare(a.at)).map((movement) => <tr key={movement.id}>
        <td>{date.format(new Date(movement.at))}</td><td>{movement.category}</td><td>{movement.note}</td>
        <td>{money.format(movement.cents / 100)}</td><td>{accounts.get(movement.accountId)?.name ?? '—'}</td>
      </tr>)}</tbody>
    </table>
  </div>, document.body);
}
