import { useRef, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { money, orderItemDisplayName, tableLabel } from '@/lib/format';
import { clientId } from '@/lib/id';
import { useT } from '@/lib/i18n';
import { isForeignTable, TABLE_STATUS } from '@/lib/status';
import { useAuth } from '@/store/auth';
import type { Hall, Order } from '@/types';
import { useMoveOrderItems } from './api';
import { activeSplitItems, indivisibleSplitItem, splitItemSelection } from './splitBillModel';

type MoveResult = { sourceOrder: Order; targetOrder: Order };

/** Выбор блюд, количества и стола для переноса — общий для окна на телефоне и экрана кассы. */
export function useMoveItemsDraft(order: Order, initialItemIds: string[], halls: Hall[], onMoved: (result: MoveResult) => void) {
  const move = useMoveOrderItems();
  const viewerId = useAuth((state) => (state.user?.role === 'WAITER' ? state.user.id : null));
  const request = useRef<{ payload: string; key: string }>();
  const submitting = useRef(false);
  const items = activeSplitItems(order.items);
  const [selected, setSelected] = useState<Record<string, string>>(() => Object.fromEntries(items
    .filter((item) => initialItemIds.includes(item.id)).map((item) => [item.id, String(item.quantity)])));
  const [targetId, setTargetId] = useState<string | null>(null);
  const lines = splitItemSelection(items, selected, true);
  const allSelected = items.length > 0 && items.every((item) => Number(selected[item.id]) === item.quantity);
  const groups = halls
    .map((hall) => ({ id: hall.id, name: hall.name, tables: hall.tables.filter((table) => table.id !== order.table.id) }))
    .filter((group) => group.tables.length > 0);
  const target = groups.flatMap((group) => group.tables).find((table) => table.id === targetId);

  function pickTable(tableId: string) {
    move.reset();
    setTargetId(tableId);
  }

  function toggleAll() {
    move.reset();
    setSelected(allSelected ? {} : Object.fromEntries(items.map((item) => [item.id, String(item.quantity)])));
  }

  /** Что произойдёт после переноса: зависит от того, весь ли это заказ и свободен ли стол. */
  const outcome = !target ? null : allSelected
    ? target.status === 'free' ? 'Весь заказ переедет на этот стол.' : 'Все блюда добавятся в заказ этого стола, а этот заказ закроется.'
    : target.status === 'free' ? 'Стол свободен: на нём откроется новый заказ.' : 'Блюда добавятся в заказ этого стола.';

  function change(itemId: string, quantity?: string) {
    move.reset();
    setSelected((current) => {
      if (quantity !== undefined) return { ...current, [itemId]: quantity };
      const remaining = { ...current };
      delete remaining[itemId];
      return remaining;
    });
  }

  async function submit() {
    if (submitting.current || !lines || !targetId) return;
    const payload = JSON.stringify([targetId, lines]);
    // Повтор того же переноса (например, после обрыва сети) идёт с тем же ключом и не задваивает блюда.
    if (request.current?.payload !== payload) request.current = { payload, key: clientId() };
    submitting.current = true;
    try {
      onMoved(await move.mutateAsync({ orderId: order.id, targetTableId: targetId, items: lines, idempotencyKey: request.current.key }));
    } catch {
      // Ошибка показана в окне, выбор сохраняется для повтора.
    } finally {
      submitting.current = false;
    }
  }

  return { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, groups, target, targetId, pickTable, submit, submitting };
}

/** Перенос блюд на другой стол: в его заказ или, если стол свободен, в новый заказ. */
export function MoveItemsModal({ order, initialItemIds, halls, onClose, onMoved }: {
  order: Order;
  /** Блюда, отмеченные заранее (из меню блюда или выбора на кассе). */
  initialItemIds: string[];
  halls: Hall[];
  onClose: () => void;
  onMoved: (result: MoveResult) => void;
}) {
  const t = useT();
  const { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, groups, targetId, pickTable, submit, submitting } =
    useMoveItemsDraft(order, initialItemIds, halls, onMoved);

  function close() {
    if (!submitting.current) onClose();
  }

  return <Modal open kind="screen" title={t('Перенести на другой стол')} onClose={close} panelClassName="max-w-xl"
    footer={<div className="space-y-2">
      {outcome && <p className="text-sm text-text-muted">{t(outcome)}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-secondary btn-lg flex-1" disabled={move.isPending} onClick={close}>{t('Отмена')}</button>
        <button type="submit" form="move-items-form" className="btn-primary btn-lg flex-1 font-semibold"
          disabled={move.isPending || !lines || !targetId}>
          {move.isPending ? <Spinner /> : t('Перенести')}
        </button>
      </div>
    </div>}>
    <form id="move-items-form" className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-text-secondary">{t('Отметьте блюда и количество для переноса.')}</p>
          <button type="button" className="shrink-0 text-sm font-medium text-primary" disabled={move.isPending}
            onClick={toggleAll}>{t(allSelected ? 'Снять все' : 'Выбрать все')}</button>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {items.map((item) => {
            const name = orderItemDisplayName(item);
            const quantity = selected[item.id];
            return <li key={item.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" disabled={move.isPending}
                  checked={quantity !== undefined} onChange={(event) => change(item.id, event.target.checked ? String(item.quantity) : undefined)} />
                <span className="min-w-0">
                  <span className="block break-words font-medium text-text-primary">{name}</span>
                  <span className="text-sm text-text-muted">×{item.quantity} · {money(item.finalPrice)}</span>
                </span>
              </label>
              {quantity !== undefined && !indivisibleSplitItem(item) && <label className="flex shrink-0 items-center gap-2 text-sm text-text-secondary">
                {t('Количество')}
                <input type="number" inputMode="numeric" min={1} max={item.quantity} step={1} className="input w-[4.5rem] px-2"
                  aria-label={`${t('Количество')} · ${name}`} value={quantity} disabled={move.isPending} required
                  onChange={(event) => change(item.id, event.target.value)} />
              </label>}
            </li>;
          })}
        </ul>
      </div>
      <div className="space-y-3">
        <p className="text-sm text-text-secondary">{t('Выберите стол, на который нужно перенести блюда')}</p>
        {!groups.length && <p className="py-6 text-center text-sm text-text-muted">{t('Нет доступных столов для переноса')}</p>}
        {groups.map((group) => (
          <div key={group.id}>
            {groups.length > 1 && <p className="mb-1.5 text-xs font-medium text-text-muted">{group.name}</p>}
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {group.tables.map((table) => {
                const foreign = isForeignTable(table, viewerId);
                const chosen = table.id === targetId;
                const label = tableLabel(table, t('Стол'));
                return <button key={table.id} type="button" disabled={foreign || move.isPending}
                  title={foreign ? `${label} · ${t('Стол занят другим официантом')}` : label} aria-pressed={chosen}
                  onClick={() => pickTable(table.id)}
                  className={`relative flex h-[60px] flex-col items-center justify-center rounded-xl border text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    chosen ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-primary hover:border-primary/40'
                  }`}>
                  <span className="max-w-full truncate px-1">{table.name || table.number}</span>
                  {!chosen && table.status !== 'free' && <span className={`absolute right-2 top-2 h-2.5 w-2.5 rounded-full ${
                    TABLE_STATUS[foreign ? 'occupied' : table.status].dot}`} />}
                </button>;
              })}
            </div>
          </div>
        ))}
      </div>
      {move.isError && <p className="text-sm text-danger" role="alert">{apiError(move.error)}</p>}
    </form>
  </Modal>;
}
