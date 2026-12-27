import { useEffect, useState, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../../components/WorkspacePending';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import {
  atlasOpensLabel, useAtlasMutations, useAtlasOrderAction, useAtlasOrders, useAtlasRestaurant,
  type AtlasOrder, type AtlasOrderStatus, type AtlasPeriod, type AtlasStatus,
} from './atlas-api';

export const ATLAS_PERIODS: { value: AtlasPeriod; label: string }[] = [
  { value: 'day', label: 'Сегодня' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
  { value: 'all', label: 'Всё время' },
];

const STATUS_LABEL: Record<AtlasOrderStatus, string> = {
  PLACED: 'Новый',
  CONFIRMED: 'Принят',
  PREPARING: 'Готовится',
  READY: 'Готов',
  DELIVERING: 'В пути',
  COMPLETED: 'Выполнен',
  CANCELLED: 'Отменён',
};

/** Статус заказа EDU POS на кухне — словами для менеджера. */
const KITCHEN_LABEL: Record<string, string> = {
  sent_to_kitchen: 'отправлен на кухню',
  accepted_by_kitchen: 'принят кухней',
  cooking: 'готовится',
  ready: 'готов',
  picked_up: 'забран с кухни',
  served: 'выдан',
  waiting_payment: 'ждёт оплаты',
  paid: 'оплачен',
  rejected: 'кухня отказала',
  partially_rejected: 'кухня отказала частично',
  cancelled: 'отменён',
};

const COURIER_LABEL: Record<string, string> = {
  SEARCHING: 'ищем курьера',
  ASSIGNED: 'курьер едет в кафе',
  ARRIVED: 'курьер в кафе',
  IN_PROGRESS: 'курьер везёт заказ',
  COMPLETED: 'заказ доставлен',
  CANCELLED: 'доставка отменена',
  NO_DRIVER: 'курьер не найден',
};

const CANCEL_REASONS = ['Нет ингредиентов', 'Кухня перегружена', 'Кафе закрывается'];
/** Причина только для доставки: у самовывоза адреса нет. */
const DELIVERY_CANCEL_REASON = 'Не доставляем по этому адресу';
const COOKING: AtlasOrderStatus[] = ['CONFIRMED', 'PREPARING'];
const IN_WORK: AtlasOrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY', 'DELIVERING'];

/** Текущее время, обновляется раз в полминуты: по нему считается «5 мин назад». */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayClock = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function useAgo() {
  const t = useT();
  return (iso: string, now: number) => {
    const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
    if (minutes < 1) return t('только что');
    if (minutes < 60) return `${minutes} ${t('мин назад')}`;
    return `${Math.floor(minutes / 60)} ${t('ч')} ${minutes % 60} ${t('мин назад')}`;
  };
}

function paymentText(order: AtlasOrder) {
  if (order.paymentMethod !== 'ONLINE') return order.fulfillment === 'DELIVERY' ? 'Оплата курьеру при получении' : 'Оплата при получении';
  if (order.paymentConfirmed) return 'Перевод по QR — оплата подтверждена';
  return order.paymentClaimed ? 'Перевод по QR — клиент отметил оплату' : 'Перевод по QR — клиент ещё не оплатил';
}

/**
 * «Заказы»: заказы доставки Atlas. Менеджер принимает новый заказ и задаёт время приготовления
 * или отказывает; принятый заказ уходит на кухню EDU POS, готовность возвращается в Atlas сама.
 */
export function AtlasOrders({ status }: { status: AtlasStatus }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('orders');
  const notify = useQrNotify();
  const [period, setPeriod] = useState<AtlasPeriod>('day');
  const orders = useAtlasOrders(period);
  const restaurant = useAtlasRestaurant();
  const { setOpen } = useAtlasMutations();
  const now = useNow();
  const [cancelling, setCancelling] = useState<AtlasOrder | null>(null);

  const list = orders.data ?? [];
  const fresh = list.filter((order) => order.status === 'PLACED').reverse();
  const working = list.filter((order) => IN_WORK.includes(order.status)).reverse();
  const finished = list.filter((order) => order.status === 'COMPLETED' || order.status === 'CANCELLED');

  return (
    <div className="atlas-orders">
      <div className="atlas-bar">
        <div className="qr-segment" role="group" aria-label={t('Период')}>
          {ATLAS_PERIODS.map((item) => (
            <button key={item.value} type="button" aria-pressed={period === item.value} onClick={() => setPeriod(item.value)}>{t(item.label)}</button>
          ))}
        </div>
        {restaurant.data && (
          <label className="atlas-open">
            <Toggle
              checked={restaurant.data.isOpen}
              disabled={!editable || setOpen.isPending}
              ariaLabel={t('Принимаем заказы в Atlas')}
              onChange={(isOpen) => setOpen.mutate(isOpen, {
                onSuccess: () => notify.success(t(isOpen ? 'Кафе принимает заказы в Atlas' : 'Приём заказов в Atlas остановлен')),
                onError: notify.error,
              })}
            />
            <span>{t(restaurant.data.isOpen ? 'Принимаем заказы в Atlas' : 'Приём заказов в Atlas остановлен')}</span>
          </label>
        )}
      </div>

      {restaurant.data && !restaurant.data.published && (
        <p className="atlas-note" data-tone="warning" role="status">
          {t('Кафе пока не показано клиентам в приложении Atlas. Публикацию включает оператор Atlas.')}
        </p>
      )}
      {restaurant.data?.isOpen && restaurant.data.hours && !restaurant.data.hours.openNow && (
        <p className="atlas-note" data-tone="warning" role="status">
          {t('Сейчас кафе закрыто по времени работы — заказы из Atlas не приходят.')}
          {restaurant.data.hours.opensAt && ` ${t('Откроется')} ${atlasOpensLabel(restaurant.data.hours.opensAt, t)}.`}
          {` ${t('Время работы меняется в кабинете кафе Atlas: «Настройки» → «Время работы».')}`}
        </p>
      )}
      {status.orders?.error && (
        <p className="atlas-note" data-tone="danger" role="alert">{t('Заказы не обновляются')}: {status.orders.error}</p>
      )}
      {status.autoAccept && (
        <p className="atlas-note" role="status">{t('Автоприём включён: новые заказы сразу уходят на кухню. Заказы с переводом по QR ждут, пока вы подтвердите оплату.')}</p>
      )}

      {orders.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-danger">{apiError(orders.error)}</p>
          <button type="button" className="btn-secondary btn-md" onClick={() => void orders.refetch()}>{t('Повторить')}</button>
        </div>
      ) : !orders.data ? (
        <WorkspacePending />
      ) : (
        <>
          <Group title={t('Новые')} count={fresh.length} empty={t('Новых заказов нет. Заказ появится здесь, как только клиент оформит его в Atlas.')}>
            {fresh.map((order) => (
              <OrderCard key={order.id} order={order} now={now} editable={editable} defaultPrep={status.defaultPrepMinutes ?? 20} onCancel={setCancelling} />
            ))}
          </Group>
          <Group title={t('В работе')} count={working.length} empty={t('Сейчас нет заказов в работе.')}>
            {working.map((order) => (
              <OrderCard key={order.id} order={order} now={now} editable={editable} defaultPrep={status.defaultPrepMinutes ?? 20} onCancel={setCancelling} />
            ))}
          </Group>
          <section className="atlas-group">
            <h2>{t('Завершённые')} <span>{finished.length}</span></h2>
            {finished.length === 0 ? <p className="atlas-empty">{t('За этот период завершённых заказов нет.')}</p> : (
              <div className="atlas-table-wrap">
                <table className="atlas-table">
                  <thead>
                    <tr>
                      <th>{t('Заказ')}</th><th>{t('Оформлен')}</th><th>{t('Тип')}</th><th>{t('Клиент')}</th>
                      <th>{t('Состав')}</th><th className="atlas-num">{t('Блюда')}</th><th>{t('Итог')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finished.map((order) => (
                      <tr key={order.id}>
                        <td>{order.number}</td>
                        <td>{dayClock(order.placedAt)}</td>
                        <td>{t(order.fulfillment === 'DELIVERY' ? 'Доставка' : 'Самовывоз')}</td>
                        <td>{order.customerName || order.customerPhone || '—'}</td>
                        <td className="atlas-cell-items">{order.items.map((item) => `${item.name} ×${item.quantity}`).join(', ')}</td>
                        <td className="atlas-num">{money(order.subtotal)}</td>
                        <td>
                          <span className="atlas-status" data-status={order.status}>{t(STATUS_LABEL[order.status])}</span>
                          {order.status === 'CANCELLED' && order.cancelReason && <span className="atlas-reason">{order.cancelReason}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {cancelling && <CancelDialog order={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section className="atlas-group">
      <h2>{title} <span>{count}</span></h2>
      {count === 0 ? <p className="atlas-empty">{empty}</p> : <div className="atlas-cards">{children}</div>}
    </section>
  );
}

function OrderCard({ order, now, editable, defaultPrep, onCancel }: {
  order: AtlasOrder;
  now: number;
  editable: boolean;
  defaultPrep: number;
  onCancel: (order: AtlasOrder) => void;
}) {
  const t = useT();
  const ago = useAgo();
  const notify = useQrNotify();
  const action = useAtlasOrderAction();
  const [prep, setPrep] = useState(defaultPrep);
  const [paid, setPaid] = useState(false);
  const busy = action.isPending;
  const delivery = order.fulfillment === 'DELIVERY';
  const needsPayment = order.status === 'PLACED' && order.paymentMethod === 'ONLINE' && !order.paymentConfirmed;
  const cooking = COOKING.includes(order.status);
  const courierLost = !!order.courier?.status && ['NO_DRIVER', 'CANCELLED'].includes(order.courier.status);
  const ownCourier = order.deliveryMethod === 'OWN';
  const unknown = order.items.filter((item) => !item.mapped);

  function run(body: Parameters<typeof action.mutate>[0], done: string) {
    action.mutate(body, { onSuccess: () => notify.success(t(done)), onError: notify.error });
  }

  return (
    <article className="atlas-card" data-status={order.status}>
      <header>
        <b>{order.number}</b>
        <span className="atlas-chip">{t(delivery ? 'Доставка' : 'Самовывоз')}</span>
        <span className="atlas-status" data-status={order.status}>{t(STATUS_LABEL[order.status])}</span>
        <time dateTime={order.placedAt} title={dayClock(order.placedAt)}>{clock(order.placedAt)} · {ago(order.placedAt, now)}</time>
      </header>

      <div className="atlas-card-who">
        <p>
          {order.customerName || t('Клиент')}
          {order.customerPhone && <> · <a href={`tel:${order.customerPhone}`}>{order.customerPhone}</a></>}
        </p>
        {delivery && order.address && <p className="atlas-muted">{order.address}</p>}
        {order.comment && <p className="atlas-comment">{order.comment}</p>}
      </div>

      <ul className="atlas-lines">
        {order.items.map((item, index) => (
          <li key={index}>
            <span>
              {item.name}
              {(item.portion || item.options.length > 0) && <small>{[item.portion, ...item.options].filter(Boolean).join(', ')}</small>}
            </span>
            <i>×{item.quantity}</i>
            <b>{money(item.lineTotal)}</b>
          </li>
        ))}
      </ul>
      <p className="atlas-total">
        <span>{t('Блюда')} {money(order.subtotal)}{delivery && <> · {t('Доставка')} {money(order.deliveryFee)}</>}</span>
        <b>{money(order.total)}</b>
      </p>
      <p className="atlas-muted">{t(paymentText(order))}</p>

      {unknown.length > 0 && order.status === 'PLACED' && (
        <p className="atlas-note" data-tone="warning">
          {t('Этих блюд нет в меню EDU POS, заказ на кухню не уйдёт')}: {unknown.map((item) => item.name).join(', ')}
        </p>
      )}
      {order.kitchen && (
        <p className="atlas-muted">
          {t('Кухня')}: {t('заказ')} {displayOrderNumber(order.kitchen.orderNumber)} — {t(KITCHEN_LABEL[order.kitchen.status] ?? order.kitchen.status)}
          {order.acceptedByName && <> · {t('принял')} {order.acceptedByName}</>}
        </p>
      )}
      {order.kitchenError && <p className="atlas-note" data-tone="danger" role="alert">{t('Заказ не ушёл на кухню')}: {order.kitchenError}</p>}
      {cooking && order.estimatedReadyAt && <p className="atlas-muted">{t('Обещали приготовить к')} {clock(order.estimatedReadyAt)}</p>}
      {delivery && order.courier && (
        <p className="atlas-muted">
          {t(ownCourier ? 'Свой курьер' : 'Курьер Atlas')}: {[order.courier.name, order.courier.status ? t(COURIER_LABEL[order.courier.status] ?? order.courier.status) : null].filter(Boolean).join(' — ') || t('назначен')}
          {order.courier.phone && <> · <a href={`tel:${order.courier.phone}`}>{order.courier.phone}</a></>}
        </p>
      )}

      {editable && order.status === 'PLACED' && (
        <footer>
          {needsPayment && (
            <label className="atlas-paid">
              <input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)} />
              <span>{t('Оплата поступила — перевод проверен')}</span>
            </label>
          )}
          <div className="atlas-prep" role="group" aria-label={t('Время приготовления')}>
            <span>{t('Приготовим за')}</span>
            <button type="button" aria-label={t('Меньше')} disabled={prep <= 5} onClick={() => setPrep((value) => Math.max(5, value - 5))}>−</button>
            <b>{prep} {t('мин')}</b>
            <button type="button" aria-label={t('Больше')} disabled={prep >= 240} onClick={() => setPrep((value) => Math.min(240, value + 5))}>+</button>
          </div>
          <div className="atlas-actions">
            <button type="button" className="btn-secondary btn-md" disabled={busy} onClick={() => onCancel(order)}>{t('Отказать')}</button>
            <button
              type="button" className="btn-primary btn-md" disabled={busy || (needsPayment && !paid)}
              onClick={() => run({ id: order.id, action: 'accept', prepMinutes: prep, ...(needsPayment ? { paymentReceived: true } : {}) }, 'Заказ принят и отправлен на кухню')}
            >
              {t(busy ? 'Принимаем…' : 'Принять')}
            </button>
          </div>
        </footer>
      )}

      {editable && cooking && (
        <footer>
          <div className="atlas-actions">
            <button type="button" className="btn-secondary btn-md" disabled={busy} onClick={() => onCancel(order)}>{t('Отменить')}</button>
            {!order.kitchen && (
              <>
                <button type="button" className="btn-secondary btn-md" disabled={busy} onClick={() => run({ id: order.id, action: 'ready' }, 'Заказ отмечен готовым')}>{t('Готов')}</button>
                <button type="button" className="btn-primary btn-md" disabled={busy} onClick={() => run({ id: order.id, action: 'accept' }, 'Заказ отправлен на кухню')}>{t('Отправить на кухню')}</button>
              </>
            )}
          </div>
          {order.kitchen && <p className="atlas-muted">{t('Готовность придёт с кухни: когда повар отметит заказ готовым, Atlas узнает об этом сам.')}</p>}
        </footer>
      )}

      {editable && order.status === 'READY' && (
        <footer>
          <div className="atlas-actions">
            {!delivery && <button type="button" className="btn-primary btn-md" disabled={busy} onClick={() => run({ id: order.id, action: 'complete' }, 'Заказ выдан клиенту')}>{t('Выдан клиенту')}</button>}
            {delivery && !ownCourier && (!order.courier || courierLost) && (
              <button type="button" className="btn-primary btn-md" disabled={busy} onClick={() => run({ id: order.id, action: 'courier' }, 'Курьер Atlas вызван')}>
                {t(courierLost ? 'Вызвать курьера ещё раз' : 'Вызвать курьера Atlas')}
              </button>
            )}
          </div>
          {delivery && !order.courier && <p className="atlas-muted">{t('Своего курьера назначают в кабинете кафе Atlas.')}</p>}
        </footer>
      )}

      {editable && order.status === 'DELIVERING' && ownCourier && (
        <footer>
          <div className="atlas-actions">
            <button type="button" className="btn-primary btn-md" disabled={busy} onClick={() => run({ id: order.id, action: 'complete' }, 'Заказ доставлен')}>{t('Доставлен')}</button>
          </div>
        </footer>
      )}
    </article>
  );
}

/** Отказ от нового заказа или отмена принятого — с причиной: её увидит клиент. */
function CancelDialog({ order, onClose }: { order: AtlasOrder; onClose: () => void }) {
  const t = useT();
  const notify = useQrNotify();
  const action = useAtlasOrderAction();
  const [reason, setReason] = useState('');
  const fresh = order.status === 'PLACED';
  const text = reason.trim();

  function submit() {
    if (text.length < 2 || action.isPending) return;
    action.mutate({ id: order.id, action: 'cancel', reason: text }, {
      onSuccess: () => {
        notify.success(t(fresh ? 'Заказ отклонён' : 'Заказ отменён'));
        onClose();
      },
      onError: notify.error,
    });
  }

  return (
    <Modal
      kind="sheet"
      open
      onClose={onClose}
      title={`${t(fresh ? 'Отказать в заказе' : 'Отменить заказ')} ${order.number}?`}
      manageFocus
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary btn-md" onClick={onClose}>{t('Назад')}</button>
          <button type="submit" form="atlas-cancel" className="btn-danger btn-md" disabled={text.length < 2 || action.isPending}>
            {t(action.isPending ? 'Отменяем…' : fresh ? 'Отказать' : 'Отменить заказ')}
          </button>
        </div>
      }
    >
      <form id="atlas-cancel" className="space-y-3" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <p className="text-sm leading-6 text-text-secondary">
          {t(fresh
            ? 'Клиент получит уведомление об отказе с причиной.'
            : 'Клиент получит уведомление об отмене с причиной, а заказ снимется с кухни.')}
        </p>
        <div className="atlas-reasons" role="group" aria-label={t('Частые причины')}>
          {(order.fulfillment === 'DELIVERY' ? [...CANCEL_REASONS, DELIVERY_CANCEL_REASON] : CANCEL_REASONS).map((item) => (
            <button key={item} type="button" aria-pressed={reason === t(item)} onClick={() => setReason(t(item))}>{t(item)}</button>
          ))}
        </div>
        <label className="block text-sm font-medium" htmlFor="atlas-cancel-reason">{t('Причина')}</label>
        <input id="atlas-cancel-reason" className="input" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('Напишите причину')} />
      </form>
    </Modal>
  );
}
