import { useState } from 'react';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money, orderItemDisplayName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Hall, Order } from '@/types';
import { useMoveItemsDraft } from '../MoveItemsModal';
import { indivisibleSplitItem } from '../splitBillModel';
import { Chevron } from './PosParts';
import { PosTablePicker } from './PosTableScreens';

/**
 * Перенос блюд на другой стол в раскладке кассы: слева блюда заказа (нажатие отмечает, количество — стрелками),
 * справа столы зала плитками, как на экране «Столы»; внизу «Отмена» и «Перенести».
 */
export function PosMoveItems({ order, initialItemIds, halls, ordersByTable, onClose, onMoved }: {
  order: Order;
  initialItemIds: string[];
  halls: Hall[];
  /** Открытый заказ каждого стола — для суммы на плитке. */
  ordersByTable: Map<string, Order>;
  onClose: () => void;
  onMoved: (result: { sourceOrder: Order; targetOrder: Order }) => void;
}) {
  const t = useT();
  const { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, targetId, pickTable, submit, submitting } =
    useMoveItemsDraft(order, initialItemIds, halls, onMoved);
  const [focusId, setFocusId] = useState<string | null>(() => initialItemIds[0] ?? null);
  const focused = items.find((item) => item.id === focusId && selected[item.id] !== undefined && !indivisibleSplitItem(item));
  const count = focused ? Number(selected[focused.id]) || 0 : 0;
  const busy = move.isPending;

  function close() {
    if (!submitting.current) onClose();
  }

  function toggle(item: Order['items'][number]) {
    if (selected[item.id] === undefined) {
      change(item.id, String(item.quantity));
      setFocusId(item.id);
    } else if (focusId !== item.id && !indivisibleSplitItem(item)) {
      // Повторное нажатие на отмеченное блюдо с несколькими порциями сначала даёт выбрать количество.
      setFocusId(item.id);
    } else {
      change(item.id);
      setFocusId(null);
    }
  }

  const hint = t(outcome ?? (allSelected ? 'Выбран весь заказ. Выберите стол справа.' : 'Отметьте блюда слева и выберите стол справа.'));

  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--fixed" disabled={busy} onClick={close}>{t('Назад')}</button>
        <div className="pos-info">
          <span className="pos-info-title">{t('Перенести на другой стол')}</span>
          <div className="pos-info-sub">
            <span>{t('Заказ')} {displayOrderNumber(order.orderNumber)}</span>
            <span>{t('Стол')}: {order.table.name || order.table.number}</span>
            {order.table.hall?.name && <span>{order.table.hall.name}</span>}
          </div>
        </div>
      </div>
      <div className={`pos-notice${move.isError ? '' : ' pos-notice--hint'}`} role={move.isError ? 'alert' : 'status'}>
        <span>{move.isError ? apiError(move.error) : hint}</span>
      </div>

      <div className="pos-body">
        <div className="pos-col pos-col--order">
          <div className="pos-joined pos-row">
            <span className="pos-tile pos-tile--grow">{t('Блюда для переноса')}</span>
            <button type="button" aria-pressed={allSelected} disabled={busy}
              className={`pos-tile pos-tile--action${allSelected ? ' pos-tile--accent' : ''}`}
              onClick={() => { toggleAll(); setFocusId(null); }}>{t('Весь заказ')}</button>
          </div>
          <div className="pos-list">
            {items.map((item) => {
              const chosen = selected[item.id];
              return (
                <button key={item.id} type="button" className="pos-line" aria-pressed={chosen !== undefined} disabled={busy}
                  onClick={() => toggle(item)}>
                  <span className="pos-line-name">{orderItemDisplayName(item)}</span>
                  <span>{chosen !== undefined && Number(chosen) !== item.quantity ? `${chosen}/${item.quantity}` : item.quantity}</span>
                  <span>{money(item.finalPrice)}</span>
                </button>
              );
            })}
          </div>
          {focused && (
            <div className="pos-joined pos-row" role="group" aria-label={`${t('Количество')} · ${orderItemDisplayName(focused)}`}>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Меньше')} disabled={busy || count <= 1}
                onClick={() => change(focused.id, String(count - 1))}><Chevron direction="left" /></button>
              <span className="pos-tile pos-tile--grow" aria-live="polite">
                {t('Количество')}: {count} / {focused.quantity}
              </span>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Больше')} disabled={busy || count >= focused.quantity}
                onClick={() => change(focused.id, String(count + 1))}><Chevron direction="right" /></button>
            </div>
          )}
        </div>

        <div className="pos-col pos-col--wide">
          <PosTablePicker halls={halls} excludeId={order.table.id} viewerId={viewerId} ordersByTable={ordersByTable}
            selectedId={targetId} busy={busy} columns={4} onPick={(table) => pickTable(table.id)} />
        </div>
      </div>

      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--grow pos-tile--red" disabled={busy} onClick={close}>{t('Отмена')}</button>
        <button type="button" className="pos-tile pos-tile--grow pos-tile--green" disabled={busy || !lines || !targetId}
          onClick={() => void submit()}>
          {busy ? <Spinner /> : t('Перенести')}
        </button>
      </div>
    </div>
  );
}
