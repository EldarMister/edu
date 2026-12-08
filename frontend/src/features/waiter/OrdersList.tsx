import { usePublicSettings } from '@/features/settings/api';
import { waiterOrderPermission } from '@/lib/order-permissions';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Order } from '@/types';
import { OrderBadge } from '@/components/StatusBadge';
import { displayOrderNumber, money, orderPlaceLabel, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { SlidingTabs } from '@/components/SlidingTabs';
import { TERMINAL_ORDER_TYPES, orderType, type TerminalOrderType } from './OrderFulfillmentFields';

export function OrdersList({
  orders,
  onOpen,
  onClaimQr,
  claimPending,
  onEdit,
  onCancel,
  showTypeFilter = true,
  lastClosed,
  onOpenClosed,
}: {
  orders: Order[];
  onOpen: (order: Order) => void;
  onClaimQr: (order: Order) => void;
  claimPending?: boolean;
  onEdit: (order: Order) => void;
  onCancel: (order: Order) => void;
  /** All / Dine-in / Delivery switch; hidden when the waiter may not take delivery orders. */
  showTypeFilter?: boolean;
  /** Последний закрытый заказ официанта (сегодня): упаковать, заявка на статус или возврат. */
  lastClosed?: Order | null;
  onOpenClosed?: (order: Order) => void;
}) {
  const t = useT();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [type, setType] = useState<TerminalOrderType | 'all'>('all');

  const shownType = showTypeFilter ? type : 'all';
  const sortedOrders = orders.filter((order) => shownType === 'all' || orderType(order.source) === shownType).sort((a, b) => {
    const aAttention = isAttentionOrder(a) ? 1 : 0;
    const bAttention = isAttentionOrder(b) ? 1 : 0;
    if (aAttention !== bAttention) return bAttention - aAttention;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return (
    <div className="space-y-3 px-1.5">
      {/* The order-type filter slides and can be dragged, like the order and radio channel tabs. */}
      {showTypeFilter && <SlidingTabs
        label={t('Тип заказа')}
        items={[{ value: 'all', label: 'Все' } as const, ...TERMINAL_ORDER_TYPES].map(({ value, label }) => ({ key: value, label: t(label) }))}
        value={type}
        onChange={setType}
        pressed
        draggable
        className="flex w-max gap-2"
        pillClassName="rounded-lg bg-primary"
        itemClassName={(active) => `shrink-0 whitespace-nowrap rounded-lg border px-3.5 py-2 text-sm font-medium motion-safe:transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
          active ? 'border-transparent text-white' : 'border-border text-text-secondary hover:bg-background'}`}
      />}
      {!sortedOrders.length && <p className="py-12 text-center text-sm text-text-muted">{t('Активных заказов нет')}</p>}
      {sortedOrders.map((o) => {
        const attention = isAttentionOrder(o);
        const unclaimedQr = isUnclaimedQrOrder(o);
        return (
          <div
            key={o.id}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(o)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpen(o);
              }
            }}
            className={`card flex w-full cursor-pointer items-stretch gap-3 px-4 py-3.5 text-left transition-colors hover:border-primary/40 ${
              attention || unclaimedQr ? 'border-primary/40 bg-primary/5 shadow-soft' : ''
            }`}
          >
            {/* Левая часть: номер, стол, время, позиции */}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="shrink-0 text-base font-semibold text-text-primary">
                  {displayOrderNumber(o.orderNumber)}
                </span>
                {unclaimedQr && (
                  <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                    QR
                  </span>
                )}
                <span className="truncate text-sm text-text-muted">{orderPlaceLabel(o, t)}</span>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-text-light">
                <ClockIcon />
                {timeHM(o.createdAt)} · {o.items.length} {t('поз')}.
              </p>
            </div>

            {/* Правая часть: статус сверху, сумма снизу — зеркально левой */}
            <div className="flex shrink-0 flex-col items-end justify-between gap-2">
              <OrderBadge status={o.status} source={o.source} />
              {unclaimedQr && (
                <button
                  type="button"
                  disabled={claimPending}
                  onClick={(event) => {
                    event.stopPropagation();
                    onClaimQr(o);
                  }}
                  className="rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-60"
                >
                  {claimPending ? t('Берём...') : t('Взять')}
                </button>
              )}
              <span className="text-base font-semibold text-text-primary">
                {money(o.finalAmount)}
              </span>
            </div>

            {/* Три точки — меню действий над заказом */}
            {!unclaimedQr && (
              <OrderActionsMenu
                order={o}
                open={menuFor === o.id}
                onToggle={() => setMenuFor((id) => (id === o.id ? null : o.id))}
                onClose={() => setMenuFor(null)}
                onEdit={() => {
                  setMenuFor(null);
                  onEdit(o);
                }}
                onCancel={() => {
                  setMenuFor(null);
                  onCancel(o);
                }}
              />
            )}
          </div>
        );
      })}
      {lastClosed && onOpenClosed && <section className="pt-1" aria-label={t('Последний закрытый заказ')}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{t('Последний закрытый заказ')}</p>
        <button type="button" onClick={() => onOpenClosed(lastClosed)}
          className="card flex w-full items-stretch gap-3 px-4 py-3 text-left transition-colors hover:border-primary/40">
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="shrink-0 text-base font-semibold text-text-primary">{displayOrderNumber(lastClosed.orderNumber)}</span>
              <span className="truncate text-sm text-text-muted">{orderPlaceLabel(lastClosed, t)}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs text-text-light">
              <ClockIcon />
              {t('Оплачен')} {timeHM(lastClosed.closedAt ?? lastClosed.createdAt)} · {lastClosed.items.length} {t('поз')}.
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end justify-between gap-2">
            <OrderBadge status={lastClosed.status} source={lastClosed.source} />
            <span className="text-base font-semibold text-text-primary">{money(lastClosed.finalAmount)}</span>
          </span>
        </button>
      </section>}
    </div>
  );
}

function OrderActionsMenu({
  order,
  open,
  onToggle,
  onClose,
  onEdit,
  onCancel,
}: {
  order: Order;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    // Меню привязано к позиции кнопки — при прокрутке списка просто закрываем его.
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [open, onClose]);

  const settings = usePublicSettings();
  const editPermission = waiterOrderPermission(order, 'edit', settings.data?.waiterOrderPermissions);
  const canAttemptCancel = !['paid', 'cancelled', 'rejected'].includes(order.status)
    && order.items.some((item) => !['cancelled', 'rejected'].includes(item.status));
  const showEdit = editPermission.allowed;

  return (
    <div className="self-center" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        type="button"
        aria-label={t('Действия с заказом')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        className="-mr-1.5 flex w-6 items-center justify-center rounded-lg py-2 text-text-light transition-colors hover:bg-background hover:text-text-secondary"
      >
        <svg width="4" height="16" viewBox="0 0 4 16" fill="currentColor" aria-hidden>
          <circle cx="2" cy="2" r="1.6" />
          <circle cx="2" cy="8" r="1.6" />
          <circle cx="2" cy="14" r="1.6" />
        </svg>
      </button>

      {/* Меню рендерится в портал, чтобы его не обрезал прокручиваемый список. */}
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', top: pos.top, right: pos.right }}
            className="z-50 w-52 overflow-hidden rounded-xl border border-border bg-white py-1 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            {showEdit && (
              <MenuItem onClick={onEdit}>
                {t('Редактировать заказ')}
              </MenuItem>
            )}
            <MenuItem disabled={!canAttemptCancel} danger onClick={onCancel}>
              {t('Отменить заказ')}
            </MenuItem>
          </div>,
          document.body,
        )}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`block w-full px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? 'text-danger hover:bg-danger/5' : 'text-text-primary hover:bg-background'
      }`}
    >
      {children}
    </button>
  );
}

function ClockIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function isAttentionOrder(order: Order) {
  return order.requiresWaiterDecision || ['ready', 'rejected'].includes(order.status);
}

function isUnclaimedQrOrder(order: Order) {
  return order.source === 'qr' && !order.waiter;
}
