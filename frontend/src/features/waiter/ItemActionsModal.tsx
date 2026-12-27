import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { money, orderItemDisplayName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';

type Item = Order['items'][number];
export type ItemsAction = 'cancel' | 'pack' | 'status' | 'refund' | 'move';

/**
 * «Изменить» в заказе: как при разделении чека — отмечаются блюда, затем действие для всех сразу.
 * До оплаты: отменить, упаковать, поменять статус, изменить состав. После оплаты (последний закрытый заказ):
 * упаковать сразу, смена статуса и возврат — заявкой администратору.
 */
export function ItemActionsModal({ open, items, closed, pending, canMove, canCancel = true, canPack = true, canChangeStatus = true, onEditComposition, onAction, onClose }: {
  open: boolean;
  items: Item[];
  /** Заказ оплачен. */
  closed: boolean;
  /** Заявка по блюду, ожидающая администратора. */
  pending: (itemId: string) => 'cancel' | 'status' | undefined;
  /** Можно перенести отмеченные блюда на другой стол. */
  canMove?: boolean;
  /** Блюда можно отменять: у заказа Atlas состав меняют только в Atlas. */
  canCancel?: boolean;
  /** Упаковки не заведены — кнопки «Упаковать» нет. */
  canPack?: boolean;
  /** «С собой / в заведении»: в доставке и самовывозе все блюда уже с собой. */
  canChangeStatus?: boolean;
  onEditComposition?: () => void;
  onAction: (action: ItemsAction, items: Item[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = items.filter((item) => selected.includes(item.id));
  const allChosen = items.length > 0 && chosen.length === items.length;
  // Возврат оформляется по одному блюду или на весь остаток заказа.
  const refundable = chosen.length === 1 || allChosen;
  const blockedCancel = chosen.some((item) => pending(item.id));
  // Упакованные блюда повторно не упаковываются: «Упаковать» берёт только неупакованные из отмеченных.
  const packable = chosen.some((item) => !item.packed);
  const allTakeaway = chosen.length > 0 && chosen.every((item) => item.takeaway);

  function toggle(id: string, on: boolean) {
    setSelected((current) => on ? [...current, id] : current.filter((value) => value !== id));
  }

  function run(action: ItemsAction) {
    if (!chosen.length) return;
    onAction(action, chosen);
    setSelected([]);
  }

  function close() {
    setSelected([]);
    onClose();
  }

  const button = 'btn btn-lg min-w-0 border px-2 font-medium disabled:opacity-50';
  return <Modal open={open} kind="sheet" onClose={close} title={t(closed ? 'Закрытый заказ' : 'Изменить заказ')} panelClassName="max-w-xl"
    footer={<div className="space-y-2">
      <div className={`grid gap-2 ${canPack && canChangeStatus ? 'grid-cols-3' : canPack || canChangeStatus ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {closed
          ? <button type="button" className={`${button} border-primary bg-white text-primary hover:bg-primary/5`}
            disabled={!refundable} title={refundable ? undefined : t('Возврат — по одному блюду или весь заказ')}
            onClick={() => run('refund')}>{t('Возврат')}</button>
          : <button type="button" className={`${button} border-danger/60 bg-white text-danger hover:bg-danger/5`}
            disabled={!canCancel || !chosen.length || blockedCancel} title={canCancel ? undefined : t('Состав заказа Atlas меняют в Atlas')}
            onClick={() => run('cancel')}>{t('Отменить')}</button>}
        {canPack && <button type="button" className={`${button} border-primary bg-white text-primary hover:bg-primary/5`}
          disabled={!packable} title={chosen.length && !packable ? t('Уже упаковано') : undefined}
          onClick={() => run('pack')}>{t('Упаковать')}</button>}
        {canChangeStatus && <button type="button" className={`${button} border-primary bg-white text-primary hover:bg-primary/5`}
          disabled={!chosen.length} onClick={() => run('status')}>{t(closed ? 'Статус' : allTakeaway ? 'В заведении' : 'С собой')}</button>}
      </div>
      {canMove && <button type="button" className="btn-secondary btn-lg w-full" disabled={!chosen.length} onClick={() => run('move')}>
        {t('Перенести на другой стол')}
      </button>}
      {onEditComposition && <button type="button" className="btn-secondary btn-lg w-full" onClick={() => { close(); onEditComposition(); }}>
        {t('Изменить состав')}
      </button>}
    </div>}>
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-text-secondary">{t(closed
          ? 'Заказ оплачен. Упаковка — сразу, смена статуса и возврат — заявкой администратору.'
          : 'Отметьте блюда и выберите действие.')}</p>
        {items.length > 1 && <button type="button" className="shrink-0 text-sm font-medium text-primary"
          onClick={() => setSelected(allChosen ? [] : items.map((item) => item.id))}>
          {t(allChosen ? 'Снять все' : 'Выбрать все')}
        </button>}
      </div>
      {!items.length && <p className="rounded-xl bg-background px-3 py-3 text-sm text-text-muted">{t('В заказе нет блюд для изменения')}</p>}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {items.map((item) => {
          const request = pending(item.id);
          return <li key={item.id}>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2.5">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary"
                checked={selected.includes(item.id)} onChange={(event) => toggle(item.id, event.target.checked)} />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium text-text-primary">{orderItemDisplayName(item)}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted">
                  ×{item.quantity} · {money(item.finalPrice)}
                  {item.takeaway && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{t('С собой')}</span>}
                  {item.packed && <span className="rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-600">{t('Упаковано')}</span>}
                  {request && <span className="text-xs font-medium text-warning">{t(request === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена')}</span>}
                </span>
              </span>
            </label>
          </li>;
        })}
      </ul>
    </div>
  </Modal>;
}
