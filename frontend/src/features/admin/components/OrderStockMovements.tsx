import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
import { financeDateTime, financeMoney } from '../pages/finance/finance-format';
import { recipeQuantity } from '../pages/warehouse/recipe-draft-values';
import { QueryState } from '../pages/warehouse/WarehouseUi';

type OrderStockMovement = {
  id: string;
  type: 'sale' | 'return' | 'writeoff' | 'prepared-loss';
  occurredAt: string;
  name: string;
  warehouseName: string;
  unit: string;
  quantity: number;
  lineCost: number | null;
};

type OrderStockDetail = {
  rows: OrderStockMovement[];
  canViewCosts: boolean;
  totalCost: number | null;
};

const movementLabels = { sale: 'Списание', return: 'Возврат на склад', writeoff: 'Списание при отмене', 'prepared-loss': 'Потери при приготовлении' };

export function OrderStockMovements({ orderId, inTab = false }: { orderId: string; inTab?: boolean }) {
  const [open, setOpen] = useState(false);
  const costsAllowed = usePermissions().canAction('warehouseCosts');
  const query = useQuery({
    queryKey: ['admin', 'orders', 'stock-movements', orderId, costsAllowed],
    enabled: open || inTab,
    queryFn: async ({ signal }) => (await api.get<OrderStockDetail>(`/admin/orders/${encodeURIComponent(orderId)}/stock-movements`, { signal })).data,
  });
  const data = query.data;
  const showCosts = costsAllowed && data?.canViewCosts === true;
  const content = <>
    <QueryState pending={query.isPending} error={query.error}>
      {data?.rows.length ? <MovementTable data={data} showCosts={showCosts} />
        : <p className="px-4 py-3 text-sm text-text-muted">По этому чеку нет складских движений.</p>}
    </QueryState>
    {query.isError && <button type="button" className="btn-secondary btn-md mx-4 mb-3" onClick={() => void query.refetch()}>Повторить загрузку</button>}
  </>;
  if (inTab) return <div className="overflow-hidden rounded-xl border border-border">{content}</div>;
  return <details className="rounded-xl border border-border" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Списания со склада</summary>
    {open && <div className="border-t border-border">{content}</div>}
  </details>;
}

function MovementTable({ data, showCosts }: { data: OrderStockDetail; showCosts: boolean }) {
  return <div role="region" aria-label="Складские движения" tabIndex={0}
    className="overflow-x-auto overscroll-x-contain rounded-b-xl focus-visible:-outline-offset-2 focus-visible:outline-primary">
    <table className={`w-full text-sm ${showCosts ? 'min-w-[580px]' : 'min-w-[460px]'}`}>
      <caption className="sr-only">Списания со склада по заказу</caption>
      <thead className="border-b border-border bg-background/50 text-xs text-text-muted">
        <tr>
          <th scope="col" className="px-4 py-2.5 text-left font-medium">Товар и ингредиенты</th>
          <th scope="col" className="px-3 py-2.5 text-left font-medium">Склад</th>
          <th scope="col" className="px-4 py-2.5 text-right font-medium">Количество</th>
          {showCosts && <th scope="col" className="px-4 py-2.5 text-right font-medium">Себестоимость</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {data.rows.map((movement) => {
          const loss = movement.type === 'prepared-loss';
          const sign = movement.quantity < 0 ? '−' : movement.quantity > 0 && !loss ? '+' : '';
          return <tr key={movement.id} className="align-top">
            <th scope="row" className="px-4 py-3 text-left font-medium [overflow-wrap:anywhere]">
              {movement.name}
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs font-normal text-text-secondary">
                <span>{movementLabels[movement.type]}</span>
                <time dateTime={movement.occurredAt} className="whitespace-nowrap tabular-nums text-text-muted">
                  {financeDateTime(movement.occurredAt)}
                </time>
              </span>
              {loss && <span className="mt-1 block text-xs font-normal text-text-muted">Количество уже учтено в списании.</span>}
            </th>
            <td className="px-3 py-3 text-text-secondary [overflow-wrap:anywhere]">{movement.warehouseName}</td>
            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{sign}{recipeQuantity(Math.abs(movement.quantity), movement.unit)}</td>
            {showCosts && <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{financeMoney(loss ? null : movement.lineCost)}</td>}
          </tr>;
        })}
      </tbody>
      {showCosts && <tfoot className="border-t border-border bg-background/50">
        <tr className="align-top">
          <th scope="row" colSpan={3} className="px-4 py-3 text-left font-medium">
            Итоговая себестоимость
            {data.totalCost == null && <span className="mt-1 block text-xs font-normal text-text-muted">Себестоимость известна не для всех движений</span>}
          </th>
          <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{financeMoney(data.totalCost)}</td>
        </tr>
      </tfoot>}
    </table>
  </div>;
}
