import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { IconExport, IconPrinter } from '@/features/admin/components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { WorkspacePending } from '../../components/WorkspacePending';
import { api, apiError } from '@/lib/api';
import { costLabel } from './cost-format';
import { money } from '@/lib/format';
import { useStaff } from '../../api';
import { qty, useIngredients } from './api';
import { usePageFilter } from './workspace-route';
import { usePermissions } from '@/hooks/usePermissions';
import { canOpenMovementSource } from './movement-source';
import './warehouse-journal-print.css';

interface ReportRow {
  id: string;
  createdAt: string | null;
  ingredientId: string;
  ingredientName: string;
  category: string | null;
  warehouseName: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  costKnown?: boolean;
  totalCost: number | null;
  valuationAdjustment?: number;
  sourceType: string | null;
  sourceId: string | null;
  documentLabel: string | null;
  employeeName: string | null;
  reason: string | null;
  type?: string;
}
interface SalesPerformance {
  ordersCount: number;
  netRevenue: number;
  actualCost: number;
  grossMargin: number | null;
  marginPercent: number | null;
  foodCostPercent: number | null;
  missingCostLines: number;
  unknownPriceLines: number;
  complete: boolean;
  note: string;
}
interface Report {
  salesPerformance?: SalesPerformance;
  totalValuationAdjustment?: number;
  rows: ReportRow[];
  totalRows: number;
  totalCost: number | null;
  page: number;
  pageSize: number;
}
export function WarehouseReportsTab({
  warehouseId,
  warehouseIds,
  range,
  view,
  onView,
  ingredientId,
  onOpen,
  contextOnly = false,
}: {
  warehouseId?: string;
  warehouseIds?: string;
  range: { dateFrom?: string; dateTo?: string };
  view: string;
  onView: (v: string) => void;
  ingredientId?: string;
  onOpen: (type: string, id: string) => void;
  contextOnly?: boolean;
}) {
  const permissions = usePermissions();
  const canExport = permissions.canAction('exportReports');
  const canReturn = permissions.canAction('warehouseApprove');
  const [returning, setReturning] = useState<ReportRow | null>(null);
  const [item, setItem] = usePageFilter('historyItem', ingredientId ?? '');
  const [search, setSearch] = usePageFilter('historySearch');
  const [employee, setEmployee] = usePageFilter('historyEmployee');
  const staff = useStaff('', '');
  const [category, setCategory] = usePageFilter('historyCategory');
  const [type, setType] = usePageFilter('historyType');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const ingredients = useIngredients('', warehouseId);
  const params = {
    view,
    warehouseId: warehouseIds ? undefined : warehouseId,
    warehouseIds,
    from: range.dateFrom,
    to: range.dateTo,
    ingredientId: (contextOnly && ingredientId ? ingredientId : item) || undefined,
    search: search || undefined,
    employeeId: employee || undefined,
    category: category || undefined,
    type: type || undefined,
    page,
    pageSize: 100,
  };
  const query = useQuery({
    queryKey: ['admin', 'warehouse', 'reports', params],
    queryFn: async () => (await api.get<Report>('/admin/warehouse/reports', { params })).data,
  });
  async function download() {
    setExporting(true);
    setError('');
    try {
      const response = await api.get('/admin/warehouse/reports/export.csv', { params, responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Склад-${view}-${range.dateFrom ?? 'всё-время'}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setExporting(false);
    }
  }
  const categories = [...new Set((ingredients.data ?? []).flatMap((i) => (i.category ? [i.category] : [])))];
  return (
    <div className="card overflow-hidden">
      <WorkspaceHeaderActions>
        {canExport && <ToolButton icon={<IconExport aria-hidden="true" />} label="Экспорт CSV" onClick={() => void download()} disabled={exporting} />}
        <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" disabled={!query.isSuccess} onClick={() => window.print()} />
      </WorkspaceHeaderActions>
      <div className="space-y-3 border-b border-border p-4 print:hidden">
        <div className="flex flex-wrap gap-2">
          {!contextOnly && (
            <Select
              ariaLabel="Вид отчёта"
              className="h-10 min-w-48"
              value={view}
              onChange={(v) => {
                onView(v);
                setPage(1);
              }}
              options={[
                { value: 'balances', label: 'Остатки' },
                { value: 'movements', label: 'Движение товаров' },
                { value: 'purchases', label: 'Закупки' },
                { value: 'losses', label: 'Списания и потери' },
                { value: 'sales', label: 'Себестоимость продаж' },
                { value: 'variances', label: 'Расхождения' },
              ]}
            />
          )}
          {!(contextOnly && ingredientId) && (
            <input
              className="input h-10 flex-1 sm:max-w-xs"
              aria-label="Поиск в отчёте"
              placeholder="Поиск по товару"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!(contextOnly && ingredientId) && (
            <>
              <Select
                ariaLabel="Товар отчёта"
                className="h-9 min-w-44"
                value={item}
                onChange={(v) => {
                  setItem(v);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Все товары' },
                  ...(ingredients.data ?? []).map((i) => ({ value: i.id, label: i.name })),
                ]}
              />
              <Select
                ariaLabel="Категория отчёта"
                className="h-9 min-w-40"
                value={category}
                onChange={(v) => {
                  setCategory(v);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Все категории' },
                  ...categories.map((c) => ({ value: c, label: c })),
                ]}
              />
            </>
          )}
          {view !== 'balances' && (
            <Select
              ariaLabel="Сотрудник отчёта"
              className="h-9 min-w-40"
              value={employee}
              onChange={(v) => {
                setEmployee(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Все сотрудники' },
                ...(staff.data ?? []).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
          {view !== 'balances' && (
            <Select
              ariaLabel="Тип движения"
              className="h-9 min-w-40"
              value={type}
              onChange={(v) => {
                setType(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Все типы движения' },
                { value: 'purchase', label: 'Приход' },
                { value: 'sale', label: 'Продажа' },
                { value: 'return', label: 'Возврат' },
                { value: 'writeoff', label: 'Списание' },
                { value: 'inventory', label: 'Инвентаризация' },
                { value: 'correction', label: 'Корректировка' },
                { value: 'transfer', label: 'Перемещение' },
                { value: 'supplier_return', label: 'Возврат поставщику' },
                { value: 'production', label: 'Производство' },
                { value: 'processing', label: 'Переработка' },
                { value: 'cancel', label: 'Отмена' },
              ]}
            />
          )}
        </div>
        {view === 'sales' && (
          <p className="text-xs text-text-muted">
            Фактический расход по историческим движениям. Это себестоимость продуктов, без зарплаты, аренды и
            прочих расходов.
          </p>
        )}
      </div>
      {query.isPending && <WorkspacePending />}
      {(query.isError || error) && (
        <p role="alert" className="p-4 text-danger">
          {error || apiError(query.error)}
        </p>
      )}
      {query.data && (
        <>
          <WarehouseReportContents
            report={query.data}
            view={view}
            canOpen={(sourceType) => canOpenMovementSource(sourceType, permissions)}
            onOpen={onOpen}
            onReturn={canReturn ? setReturning : undefined}
          />
          {returning && <SaleReturnDialog row={returning} onClose={() => setReturning(null)} />}
          {createPortal(
            <section className="warehouse-journal-print">
              <h1>{view === 'movements' ? 'Движение товара' : 'Отчёт по складу'}</h1>
              <WarehouseReportContents report={query.data} view={view} />
            </section>,
            document.body,
          )}
          <div className="flex items-center justify-end gap-2 border-t border-border p-3 print:hidden">
            <button
              type="button"
              className="btn-secondary btn-md"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Назад
            </button>
            <span className="text-sm">
              {page} / {Math.max(1, Math.ceil(query.data.totalRows / 100))}
            </span>
            <button
              type="button"
              className="btn-secondary btn-md"
              disabled={page * 100 >= query.data.totalRows}
              onClick={() => setPage((p) => p + 1)}
            >
              Далее
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Автосписание по заказу (ингредиент или упаковка), которое на деле не потратили, возвращают на склад. */
function SaleReturnDialog({ row, onClose }: { row: ReportRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String(Math.abs(row.quantity)));
  const [reason, setReason] = useState('');
  const quantity = Number(amount.replace(',', '.'));
  const save = useMutation({
    mutationFn: async () => (await api.post('/admin/warehouse/movements/' + encodeURIComponent(row.id) + '/return',
      { quantity, reason: reason.trim() })).data,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
      onClose();
    },
  });
  const valid = Number.isFinite(quantity) && quantity > 0 && !!reason.trim();
  return <Modal open kind="dialog" manageFocus title="Вернуть на склад?" onClose={() => { if (!save.isPending) onClose(); }}
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={onClose}>Отмена</button>
      <button type="button" className="btn-primary btn-md" disabled={!valid || save.isPending} onClick={() => save.mutate()}>Вернуть</button>
    </div>}>
    <p className="text-sm text-text-secondary">
      {row.ingredientName} · {row.documentLabel ?? 'Заказ'}. Списано {qty(Math.abs(row.quantity), row.unit)}.
      Верните то, что на деле не потратили, — остаток на складе увеличится.
    </p>
    <label className="mt-4 block text-sm">
      <span className="mb-1 block text-text-muted">Количество, {row.unit}</span>
      <input className="input w-full" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
    </label>
    <label className="mt-3 block text-sm">
      <span className="mb-1 block text-text-muted">Причина</span>
      <input className="input w-full" maxLength={500} placeholder="Например: контейнер не понадобился" value={reason}
        onChange={(event) => setReason(event.target.value)} />
    </label>
    {save.error && <p role="alert" className="mt-3 text-sm text-danger">{apiError(save.error)}</p>}
  </Modal>;
}

function WarehouseReportContents({ report, view, canOpen, onOpen, onReturn }: {
  report: Report;
  view: string;
  canOpen?: (sourceType: string | null) => boolean;
  onOpen?: (type: string, id: string) => void;
  onReturn?: (row: ReportRow) => void;
}) {
  return (
    <>
      {report.salesPerformance && (
        <div className="space-y-2 border-b border-border p-4">
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
            <div>
              Выручка после скидок
              <p className="font-semibold">{money(report.salesPerformance.netRevenue)}</p>
            </div>
            <div>
              Фактическая себестоимость
              <p className="font-semibold">{costLabel(report.salesPerformance.actualCost)}</p>
            </div>
            <div>
              Фудкост, %
              <p className="font-semibold">
                {report.salesPerformance.foodCostPercent == null
                  ? '—'
                  : `${report.salesPerformance.foodCostPercent.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`}
              </p>
            </div>
            <div>
              Маржа до прочих расходов
              <p className="font-semibold">
                {report.salesPerformance.grossMargin == null
                  ? 'Недостаточно данных'
                  : money(report.salesPerformance.grossMargin)}
              </p>
            </div>
            <div>
              Маржа, %
              <p className="font-semibold">
                {report.salesPerformance.marginPercent == null
                  ? '—'
                  : `${report.salesPerformance.marginPercent.toFixed(1)}%`}
              </p>
            </div>
          </div>
          <p
            className={`text-xs ${report.salesPerformance.complete ? 'text-text-muted' : 'text-warning'}`}
          >
            {report.salesPerformance.note}
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-3 p-4 text-sm">
        <span>{report.totalRows} строк</span>
        <span className="font-semibold">
          Итого: {costLabel(report.totalCost)}
          {report.totalValuationAdjustment
            ? ` · корректировка оценки ${money(report.totalValuationAdjustment)}`
            : ''}
        </span>
      </div>
      <div className="warehouse-report-table overflow-x-auto">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead className="border-y border-border bg-background/50 text-xs text-text-muted">
            <tr>
              <th className="px-3 py-3">Товар / дата</th>
              <th className="px-3 py-3">Склад</th>
              <th className="px-3 py-3">Количество</th>
              <th className="px-3 py-3">Стоимость единицы</th>
              <th className="px-3 py-3">Сумма</th>
              {view === 'movements' && <th className="px-3 py-3">Корректировка оценки</th>}
              <th className="px-3 py-3">Документ / сотрудник</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-3">
                  <span className="font-medium">{row.ingredientName}</span>
                  <span className="block text-xs text-text-muted">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek' }) : row.category}
                  </span>
                </td>
                <td className="px-3 py-3">{row.warehouseName}</td>
                <td className="px-3 py-3">{qty(row.quantity, row.unit)}</td>
                <td className="px-3 py-3">
                  {costLabel(row.unitCost)} / {row.unit}
                </td>
                <td className="px-3 py-3">{costLabel(row.totalCost)}</td>
                {view === 'movements' && (
                  <td className="px-3 py-3">
                    {row.valuationAdjustment ? money(row.valuationAdjustment) : '—'}
                  </td>
                )}
                <td className="px-3 py-3">
                  {row.sourceId && canOpen?.(row.sourceType) && onOpen ? (
                    <button
                      type="button"
                      className="text-left text-primary"
                      onClick={() => onOpen(row.sourceType ?? '', row.sourceId!)}
                    >
                      {row.documentLabel ?? 'Открыть источник'}
                    </button>
                  ) : (
                    (row.documentLabel ?? 'Текущий остаток')
                  )}
                  {row.employeeName && (
                    <span className="block text-xs text-text-muted">{row.employeeName}</span>
                  )}
                  {onReturn && row.type === 'sale' && row.sourceType === 'order' && row.quantity < 0 && (
                    <button type="button" className="block text-xs text-primary" onClick={() => onReturn(row)}>
                      Вернуть на склад
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!report.rows.length && (
        <p className="p-8 text-center text-sm text-text-muted">По выбранным условиям движений нет.</p>
      )}
    </>
  );
}
