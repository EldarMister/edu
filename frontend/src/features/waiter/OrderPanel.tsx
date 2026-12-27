import { SplitBillMenu } from './SplitBillMenu';
import type { SplitMode } from './splitBillModel';
import { IconEllipsis, IconPrinter, IconSplit } from '@/features/admin/components/icons';
import { usePublicSettings } from '@/features/settings/api';
import { waiterItemPermission, waiterOrderPermission } from '@/lib/order-permissions';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { guestGroups } from './GuestParts';
import type { Order, OrderItemStatus, OrderSetComponent } from '@/types';
import { OrderStatusBadges } from '@/components/StatusBadge';
import { ORDER_STATUS } from '@/lib/status';
import { usePendingItemCancellations } from '@/features/requests/item-cancellations';
import { displayOrderNumber, money, orderItemDisplayName, orderPlaceLabel } from '@/lib/format';
import { ticketDishes, usePreparationStations } from '@/features/kitchen/stations';
import { useT } from '@/lib/i18n';
import { Spinner } from '@/components/Spinner';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { RadialMenu, type RadialAction } from './RadialMenu';
import { PackagingModal } from './PackagingModal';
import type { ItemServicePatch } from './api';
import { ItemActionsModal, type ItemsAction } from './ItemActionsModal';
import { useOrderPolicies } from './useOrderPolicies';
import { useTillRefundMode } from '@/features/refunds/api';
import { OrderRefundForm } from '@/features/refunds/RefundDialogs';
import { awaitsAtlasCourier, isAtlasOrder } from '@/lib/atlas-order';

/** The cash desk shows the order as large tiles: the dishes are picked in its own list on the left. */
export type OrderPanelPos = {
  itemIds: string[];
  onSelectItems: (ids: string[]) => void;
  actions: { key: string; label: string; onClick: () => void; disabled?: boolean; active?: boolean }[];
};

const ITEM_CANCEL_REASONS = ['Клиент передумал', 'Ошибка официанта', 'Другое'] as const;
/** A press held this long picks the dish, as in Poster: the list turns into checkboxes. */
const LONG_PRESS_MS = 450;

/** Poster's square checkbox: blue with a tick, or a dash when only some of a group are picked. */
function PickBox({ state }: { state: boolean | 'mixed' }) {
  return (
    <span aria-hidden className={`flex size-[22px] shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
      state ? 'border-primary bg-primary text-white' : 'border-border bg-transparent'}`}>
      {state === 'mixed' ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"><path d="M5 12h14" /></svg>
        : state ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          : null}
    </span>
  );
}

function InfoIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-primary"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden
    >
      <path d="m21.7 18.6-8.5-15a1.4 1.4 0 0 0-2.4 0l-8.5 15A1.4 1.4 0 0 0 3.5 21h17a1.4 1.4 0 0 0 1.2-2.4Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

/** Возвращает null если строка состоит только из U+FFFD (кракозябры из bash-тестов). */
function safeComment(s: string | null | undefined): string | null {
  if (!s) return null;
  if ([...s].every(c => c === '�' || c === ' ')) return null;
  return s;
}

function setComponentLabel(sc: OrderSetComponent) {
  const original = sc.originalVariantNameSnapshot
    ? `${sc.originalNameSnapshot} ${sc.originalVariantNameSnapshot}`
    : sc.originalNameSnapshot;
  if (sc.action !== 'replaced') return { original, final: null };
  const final = sc.finalVariantNameSnapshot
    ? `${sc.finalNameSnapshot} ${sc.finalVariantNameSnapshot}`
    : sc.finalNameSnapshot;
  return { original, final };
}

function itemStatusText(status: OrderItemStatus, t: (value: string) => string) {
  if (status === 'ready' || status === 'served') return t('Готово');
  if (status === 'cooking' || status === 'accepted') return t('Готовится');
  if (status === 'rejected') return t('Отказано');
  if (status === 'cancelled') return t('Отменено');
  return t('Ожидает');
}

function itemStatusClass(status: OrderItemStatus) {
  if (status === 'ready' || status === 'served') return 'text-green-600 bg-green-50';
  if (status === 'rejected' || status === 'cancelled') return 'text-danger bg-danger/5';
  if (status === 'cooking' || status === 'accepted') return 'text-text-secondary bg-background';
  return 'text-warning bg-warning/10';
}

export function OrderPanel({
  order,
  submitting,
  preliminaryPending,
  claimPending,
  onClaimQr,
  onPickedUp,
  onServed,
  onTicketsReady,
  onToPayment,
  onCourierPaid,
  onHandover,
  onPreliminaryReceipt,
  onContinueAfterRejection,
  onReplaceRejectedItem,
  onRemoveRejectedItem,
  onCancelItems,
  cancellationDeniedOpen,
  onInsufficientPermissions,
  onCancelOrder,
  onEdit,
  onSplitOrder,
  splitModes,
  onUpdateItemsService,
  onRequestItemStatus,
  onMoveItems,
  moreActions = [],
  relatedChecks,
  onSelectCheck,
  pos,
}: {
  order: Order;
  submitting: boolean;
  preliminaryPending: boolean;
  claimPending?: boolean;
  onClaimQr?: () => void;
  onPickedUp: () => void;
  onServed: () => void;
  /** Заказ Atlas с кухни без планшета: готовность отмечает касса, и Atlas зовёт курьера. */
  onTicketsReady?: () => void;
  onToPayment?: () => void;
  /** Заказ Atlas с оплатой курьеру: курьер отдаёт кассиру наличные, забирая заказ. */
  onCourierPaid?: () => void;
  /** Заказ Atlas ждёт курьера: кассир вводит код выдачи, который называет курьер. */
  onHandover?: () => void;
  onPreliminaryReceipt?: () => void;
  onContinueAfterRejection: () => void;
  onReplaceRejectedItem: (item: Order['items'][number]) => void;
  onRemoveRejectedItem: (item: Order['items'][number]) => void;
  onCancelItems: (items: Order['items'], reason: string) => void;
  cancellationDeniedOpen: boolean;
  onInsufficientPermissions: (items: Order['items']) => void;
  onCancelOrder: () => void;
  /** Открыть редактирование заказа (переиспользует логику корзины/сетов). */
  onEdit?: () => void;
  onSplitOrder?: (mode: SplitMode) => void;
  splitModes: readonly SplitMode[];
  /** «Поменять статус» (с собой / в заведении) и «Упаковать» — из меню блюда или панели «Изменить». */
  onUpdateItemsService: (items: Order['items'], patch: ItemServicePatch) => void;
  /** Оплаченный заказ: смена статуса — заявкой администратору. */
  onRequestItemStatus: (items: Order['items'], takeaway: boolean) => void;
  /** «Перенести на другой стол» — для выбранных блюд неоплаченного заказа в зале. */
  onMoveItems?: (items: Order['items']) => void;
  /** «⋯» на телефоне: действия со всем заказом — пересадить, передать, отменить. */
  moreActions?: SheetAction[];
  relatedChecks: Pick<Order, 'id' | 'orderNumber'>[];
  onSelectCheck: (id: string) => void;
  pos?: OrderPanelPos;
}) {
  const t = useT();
  const [splitAnchor, setSplitAnchor] = useState<HTMLButtonElement | null>(null);
  const [cancelIds, setCancelIds] = useState<string[]>([]);
  const [menuItemId, setMenuItemId] = useState<string | null>(null);
  // A long press turns the list into checkboxes (Poster): null — dishes open the menu one by one.
  const [selection, setSelection] = useState<string[] | null>(null);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dishesRef = useRef<HTMLDivElement>(null);
  const longPressed = useRef(false);
  const [statusIds, setStatusIds] = useState<string[]>([]);
  const [packIds, setPackIds] = useState<string[]>([]);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Заявка на возврат: id блюда, '' — весь остаток заказа, null — закрыта.
  const [refundItemId, setRefundItemId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<string>(ITEM_CANCEL_REASONS[0]);
  const [cancelOther, setCancelOther] = useState('');
  const waitingDecision = order.status === 'partially_rejected' && order.requiresWaiterDecision;
  const unclaimedQr = order.source === 'qr' && !order.waiter;
  // Редактирование доступно, пока кухня не завершила заказ (как в списке заказов).
  const settings = usePublicSettings();
  const policies = useOrderPolicies();
  // Without packaging in the warehouse there is nothing to pack into: no «Упаковать» anywhere.
  const canPack = settings.data?.hasPackaging !== false;
  const editable = waiterOrderPermission(order, 'edit', policies).allowed;
  const showEdit = !!onEdit && editable && !unclaimedQr;
  const owner = useAuth((state) => state.user?.role === 'OWNER');
  const { canOwnerOperation } = usePermissions();
  const refundMode = useTillRefundMode() ?? 'request';
  const canCancelItem = (item: Order['items'][number]) => canOwnerOperation('cancelItems')
    && (owner || waiterItemPermission(order, item, 'cancel', policies).allowed);
  const billCorrection = !['paid', 'cancelled', 'rejected'].includes(order.status);
  // Оплаченный заказ официант видит только последний закрытый: упаковка, заявки на статус и возврат.
  const closed = order.status === 'paid';
  const pendingCancellations = usePendingItemCancellations((billCorrection || closed) && !unclaimedQr ? order.id : undefined);
  const finalCancelReason = cancelReason === 'Другое' ? cancelOther.trim() || 'Другое' : cancelReason;
  const offsite = order.source === 'delivery' || order.source === 'pickup';
  // A table order taken guest by guest shows each guest's dishes under their number (Гостевая система).
  const guests = useMemo(() => offsite ? null : guestGroups(order.items), [offsite, order.items]);
  // The client ordered and paid an Atlas order in Atlas: its dishes are not cancelled one by one here.
  const fixedComposition = isAtlasOrder(order);
  // Меню блюда открывается без проверки права на отмену: запрет касается только «Отменить».
  const itemActionable = (item: Order['items'][number]) => (billCorrection || closed) && !unclaimedQr
    && item.status !== 'rejected' && item.status !== 'cancelled';
  const actionableItems = order.items.filter(itemActionable);
  // Перенос на другой стол — только для неоплаченного заказа в зале.
  const canMove = !!onMoveItems && billCorrection && !offsite && !unclaimedQr;
  const pendingRequest = (itemId: string) => {
    const request = pendingCancellations.data?.find((row) => row.itemId === itemId);
    return request ? request.kind === 'status' ? 'status' as const : 'cancel' as const : undefined;
  };
  const cancellationPending = (itemId: string) => pendingRequest(itemId) === 'cancel';
  const menuItem = order.items.find((item) => item.id === menuItemId);
  const pick = (ids: string[]) => actionableItems.filter((item) => ids.includes(item.id));
  // The radial menu acts on the picked dishes, or on the one tapped.
  const menuTargets = selection ? pick(selection) : menuItem && itemActionable(menuItem) ? [menuItem] : [];
  const menuOpen = menuTargets.length > 0 && !cancellationDeniedOpen;
  const pickedCount = selection ? menuTargets.length : 0;
  const cancelItems = closed ? [] : pick(cancelIds);
  const statusItems = pick(statusIds);
  const packItems = pick(packIds);
  const showActions = !unclaimedQr && (showEdit || actionableItems.length > 0);

  useEffect(() => {
    if (cancellationDeniedOpen) { setCancelIds([]); setMenuItemId(null); setSelection(null); }
  }, [cancellationDeniedOpen]);

  // A long order shrinks its dishes to fit the screen, down to a finger-sized row (index.css .order-dish); past
  // that the list scrolls. The size is measured loose and tight and set in between, without a React render.
  useLayoutEffect(() => {
    const list = listRef.current;
    const dishes = dishesRef.current;
    if (!list || !dishes) return;
    const fit = () => {
      const room = list.clientHeight - 16;
      dishes.style.setProperty('--order-density', '0');
      const loose = dishes.offsetHeight;
      let density = 0;
      if (room > 0 && loose > room) {
        dishes.style.setProperty('--order-density', '1');
        const tight = dishes.offsetHeight;
        // Rounded up to a twentieth, so the last dish is not cut by a pixel.
        density = tight >= room ? 1 : Math.min(1, Math.ceil(((loose - room) / (loose - tight)) * 20) / 20);
      }
      dishes.style.setProperty('--order-density', String(density));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    return () => observer.disconnect();
  }, [order.items, order.comment, guests, pendingCancellations.data, selection === null]);

  // Another order starts with nothing picked.
  useEffect(() => { setMenuItemId(null); setSelection(null); }, [order.id]);

  function closeMenu() {
    setMenuItemId(null);
    setSelection(null);
  }

  function toggleItem(id: string) {
    setMenuItemId(null);
    setSelection((current) => !current ? [id] : current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  function pickAll(items: Order['items'], on: boolean) {
    const ids = items.filter(itemActionable).map((item) => item.id);
    setMenuItemId(null);
    setSelection((current) => on ? [...new Set([...(current ?? []), ...ids])] : (current ?? []).filter((id) => !ids.includes(id)));
  }

  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  function startPress(event: PointerEvent<HTMLButtonElement>, id: string) {
    cancelPress();
    longPressed.current = false;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const timer = window.setTimeout(() => {
      press.current = null;
      longPressed.current = true;
      navigator.vibrate?.(12);
      toggleItem(id);
    }, LONG_PRESS_MS);
    press.current = { timer, x: event.clientX, y: event.clientY };
  }

  function movePress(event: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    // A finger that slides is scrolling the list, not holding the dish.
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) cancelPress();
  }

  // Выбранное блюдо не должно прятаться под кнопками меню.
  useEffect(() => {
    if (!menuItemId) return;
    document.querySelector<HTMLElement>(`[data-order-item="${menuItemId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [menuItemId]);

  function runItemsAction(action: ItemsAction | RadialAction, items: Order['items']) {
    if (!items.length) return;
    if (action === 'status') {
      const allTakeaway = items.every((item) => item.takeaway);
      if (closed) setStatusIds(items.map((item) => item.id));
      else onUpdateItemsService(items.filter((item) => !!item.takeaway === allTakeaway), { takeaway: !allTakeaway });
      return;
    }
    if (action === 'move') { if (canMove) onMoveItems?.(items); return; }
    // Упакованное блюдо повторно не упаковывается.
    if (action === 'pack') { setPackIds(items.filter((item) => !item.packed).map((item) => item.id)); return; }
    if (action === 'refund') {
      setRefundItemId(items.length === actionableItems.length && items.length > 1 ? '' : items[0].id);
      return;
    }
    if (closed || fixedComposition || items.some((item) => cancellationPending(item.id))) return;
    if (items.some((item) => !canCancelItem(item))) { onInsufficientPermissions(items); return; }
    setCancelIds(items.map((item) => item.id));
    setCancelReason(ITEM_CANCEL_REASONS[0]);
    setCancelOther('');
  }

  function runMenuAction(action: RadialAction) {
    const items = menuTargets;
    if (!items.length) return;
    if (action === 'cancel' && (closed || fixedComposition || items.some((item) => cancellationPending(item.id)))) return;
    if (action === 'pack' && items.every((item) => item.packed)) return;
    if (action === 'move' && !canMove) return;
    closeMenu();
    runItemsAction(action, items);
  }

  if (waitingDecision) {
    const decision = (
      <PartialRejectionPanel
        order={order}
        submitting={submitting}
        onContinueAfterRejection={onContinueAfterRejection}
        onReplaceRejectedItem={onReplaceRejectedItem}
        onRemoveRejectedItem={onRemoveRejectedItem}
        onCancelOrder={onCancelOrder}
      />
    );
    return pos ? <div className="pos-panel">{decision}</div> : decision;
  }

  const canPrintBill = onPreliminaryReceipt && [
    'sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready',
    'picked_up', 'partially_rejected', 'served', 'waiting_payment',
  ].includes(order.status) && !order.requiresWaiterDecision && !unclaimedQr;
  const showSplit = !!onSplitOrder && splitModes.length > 0;
  const splitDisabled = submitting || preliminaryPending;

  const dialogs = <>
      <Modal
        kind="sheet"
        open={cancelItems.length > 0 && !cancellationDeniedOpen}
        onClose={() => setCancelIds([])}
        title={t(cancelItems.length > 1 ? 'Отменить блюда' : 'Действие с блюдом')}
        panelClassName="max-w-md"
        footer={
          <div className="space-y-2">
            <button
              className="btn-danger btn-lg w-full font-semibold"
              disabled={submitting || !cancelItems.length}
              onClick={() => {
                if (!cancelItems.length) return;
                if (cancelItems.every(canCancelItem)) onCancelItems(cancelItems, finalCancelReason);
                else onInsufficientPermissions(cancelItems);
                setCancelIds([]);
              }}
            >
              {submitting ? <Spinner /> : t(cancelItems.length > 1 ? 'Отменить блюда' : 'Отменить блюдо')}
            </button>
          </div>
        }
      >
        {cancelItems.length > 0 && (
          <div className="space-y-3">
            <SelectedItems items={cancelItems} />
            {cancelItems.every(canCancelItem) && <div>
              <p className="mb-2 text-sm font-medium text-text-secondary">{t('Причина отмены')}</p>
              <div className="pos-options space-y-2">
                {ITEM_CANCEL_REASONS.map((reason) => (
                  <label
                    key={reason}
                    data-chosen={cancelReason === reason || undefined}
                    className={`pos-option flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[15px] transition-colors ${
                      cancelReason === reason ? 'border-primary bg-primary/5 text-text-primary' : 'border-border text-text-secondary'
                    }`}
                  >
                    <input
                      type="radio"
                      name="item-cancel-reason"
                      className="accent-primary"
                      checked={cancelReason === reason}
                      onChange={() => setCancelReason(reason)}
                    />
                    {t(reason)}
                  </label>
                ))}
              </div>
              {cancelReason === 'Другое' && (
                <input
                  className="input mt-2"
                  value={cancelOther}
                  maxLength={160}
                  placeholder={t('Укажите причину')}
                  onChange={(e) => setCancelOther(e.target.value)}
                />
              )}
            </div>}
          </div>
        )}
      </Modal>
      <PackagingModal orderId={order.id} items={packItems} submitting={submitting}
        onClose={() => setPackIds([])}
        onSubmit={(items, patch) => { setPackIds([]); onUpdateItemsService(items, patch); }} />
      <Modal
        kind="sheet"
        open={statusItems.length > 0}
        onClose={() => setStatusIds([])}
        title={t('Заявка на смену статуса')}
        panelClassName="max-w-sm"
      >
        {statusItems.length > 0 && (
          <div className="space-y-3">
            <SelectedItems items={statusItems} />
            <div className="grid grid-cols-2 gap-2">
              {([[false, 'В заведении'], [true, 'С собой']] as const).map(([takeaway, label]) => {
                const changed = statusItems.filter((item) => !!item.takeaway !== takeaway);
                const current = !changed.length;
                const blocked = offsite && !takeaway;
                return (
                  <button key={label} type="button" disabled={submitting || blocked} aria-pressed={current}
                    className={`h-12 rounded-xl border text-[15px] font-medium transition-colors disabled:opacity-50 ${
                      current ? 'border-primary bg-primary/5 text-primary' : 'border-border text-text-secondary hover:border-primary/40'
                    }`}
                    onClick={() => {
                      setStatusIds([]);
                      if (!current) onRequestItemStatus(changed, takeaway);
                    }}>
                    {t(label)}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-text-muted">{t('Заказ оплачен: администратор подтвердит смену статуса. Сумма чека не изменится.')}</p>
            {offsite && <p className="text-sm text-text-muted">{t('В заказе навынос все блюда с собой')}</p>}
          </div>
        )}
      </Modal>
      <ItemActionsModal open={actionsOpen} items={actionableItems} closed={closed} pending={pendingRequest} canPack={canPack}
        onEditComposition={showEdit && !closed ? onEdit : undefined}
        canMove={canMove}
        canCancel={!fixedComposition}
        canChangeStatus={!offsite}
        onClose={() => setActionsOpen(false)}
        onAction={(action, items) => { setActionsOpen(false); runItemsAction(action, items); }} />
      {refundItemId !== null && closed && <OrderRefundForm order={order} mode={refundMode} initialItemId={refundItemId || undefined}
        onClose={() => setRefundItemId(null)} />}
  </>;

  if (pos) {
    const picked = order.items.filter((item) => pos.itemIds.includes(item.id));
    const chosen = picked.filter(itemActionable);
    const single = picked.length === 1 ? picked[0] : undefined;
    const allTakeaway = chosen.length > 0 && chosen.every((item) => item.takeaway);
    const allPacked = chosen.length > 0 && chosen.every((item) => item.packed);
    const bill = pos.actions.find(({ key }) => key === 'precheck');
    const tile = (key: string, label: string, onClick: () => void, options: { disabled?: boolean; tone?: 'accent' | 'red' } = {}) => (
      <button key={key} type="button" className={`pos-tile pos-act${options.tone ? ` pos-tile--${options.tone}` : ''}`}
        disabled={options.disabled || submitting} onClick={onClick}>{t(label)}</button>
    );
    // Dishes are picked in the list on the left; with none picked the tiles act on the whole order.
    // In a delivery or pickup order every dish is takeaway already: there is nothing to switch.
    const tiles = picked.length ? [
      ...(offsite ? [] : [tile('takeaway', 'С собой', () => {
        if (closed) runItemsAction('status', chosen);
        else onUpdateItemsService(chosen.filter((item) => !!item.takeaway === allTakeaway), { takeaway: !allTakeaway });
      }, { tone: allTakeaway ? 'accent' : undefined, disabled: !chosen.length })]),
      ...(canPack ? [tile('pack', allPacked ? 'Упаковано' : 'Упаковать', () => runItemsAction('pack', chosen), { disabled: !chosen.length || allPacked })] : []),
      ...(fixedComposition && !closed ? [] : [closed
        ? tile('refund', 'Возврат', () => runItemsAction('refund', chosen),
          { disabled: chosen.length !== 1 && chosen.length !== actionableItems.length })
        : tile('cancel', chosen.length > 1 ? 'Отменить блюда' : 'Отменить блюдо', () => runItemsAction('cancel', chosen),
          { tone: 'red', disabled: !chosen.length || chosen.some((item) => cancellationPending(item.id)) })]),
      ...(canMove ? [tile('move', 'Перенести на стол', () => runItemsAction('move', chosen), { disabled: !chosen.length })] : []),
      tile('all', 'Выбрать все блюда', () => pos.onSelectItems(actionableItems.map((item) => item.id)),
        { disabled: chosen.length === actionableItems.length }),
      tile('none', 'Снять выбор', () => pos.onSelectItems([])),
    ] : [
      ...pos.actions.filter(({ key }) => key !== 'precheck').map((action) => tile(action.key, action.label, action.onClick,
        { disabled: action.disabled, tone: action.key === 'cancel' ? 'red' : action.active ? 'accent' : undefined })),
      ...(showSplit ? [<button key="split" type="button" className="pos-tile pos-act" disabled={splitDisabled}
        aria-haspopup="dialog" aria-expanded={!!splitAnchor}
        onClick={(event) => setSplitAnchor(splitAnchor ? null : event.currentTarget)}>{t('Разделить счёт')}</button>] : []),
    ];
    while (tiles.length < 6 || tiles.length % 3) tiles.push(<span key={`empty-${tiles.length}`} className="pos-tile" />);

    const facts: string[] = [];
    if (single) {
      const requested = pendingRequest(single.id);
      const comment = safeComment(single.comment);
      facts.push(itemStatusText(single.status, t));
      if (requested) facts.push(t(requested === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена'));
      if (single.packed) facts.push(t('Упаковано'));
      for (const part of single.setComponents ?? []) {
        const label = setComponentLabel(part);
        facts.push(`${label.final ? `${label.original} → ${label.final}` : label.original}${part.quantity > 1 ? ` ×${part.quantity}` : ''} · ${itemStatusText(part.status, t)}`);
      }
      if (comment) facts.push(comment);
      if (single.rejectReason && (single.status === 'rejected' || single.status === 'cancelled')) {
        facts.push(`${t(single.status === 'rejected' ? 'Отказ' : 'Причина')}: ${single.rejectReason}`);
      }
    } else if (!picked.length) {
      if (unclaimedQr) facts.push(t('Этот QR-заказ видят все официанты. Нажмите «Взять заказ», чтобы закрепить его за собой.'));
      if (offsite) {
        facts.push([order.deliveryAddress || order.pickupTime, order.deliveryCustomerName, order.deliveryCustomerPhone].filter(Boolean).join(' · '));
      }
      if (Number(order.deliveryFee) > 0) facts.push(`${t('Доставка')}: ${money(order.deliveryFee ?? 0)}`);
      for (const line of order.packagingCharges ?? []) facts.push(`${t('Упаковка')}: ${line.name} × ${Number(line.quantity)} · ${money(line.amount)}`);
      if (closed && !unclaimedQr) facts.push(t('Заказ оплачен. Выберите блюда слева, чтобы упаковать их, отправить заявку на смену статуса или возврат.'));
      else if (actionableItems.length > 0) facts.push(t(fixedComposition
        ? 'Выберите блюда слева, чтобы упаковать их. Состав заказа Atlas меняют в Atlas, отменить можно весь заказ.'
        : offsite ? 'Выберите блюда слева, чтобы упаковать или отменить их.'
        : 'Выберите блюда слева, чтобы упаковать их, отменить или отметить «С собой».'));
    }
    const head = single ? `${orderItemDisplayName(single)} ×${single.quantity} · ${money(single.finalPrice)}`
      : picked.length ? `${t('Выбрано блюд')}: ${picked.length} · ${money(picked.reduce((sum, item) => sum + Number(item.finalPrice), 0))}`
        : t('Действия с заказом');

    return (
      <>
        <div className="pos-col" style={{ flex: 1 }}>
          <div className="pos-head"><span>{head}</span></div>
          {facts.filter(Boolean).length > 0 && <div className="pos-facts">{facts.filter(Boolean).map((fact) => <p key={fact}>{fact}</p>)}</div>}
          <div className="pos-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gridAutoRows: 'minmax(0, 1fr)' }}>{tiles}</div>
        </div>
        <div className="pos-row">
          {bill && <button type="button" className="pos-tile pos-tile--action" disabled={bill.disabled} onClick={bill.onClick}>{t(bill.label)}</button>}
          <ActionButton tile order={order} submitting={submitting} claimPending={claimPending} onClaimQr={onClaimQr} onPickedUp={onPickedUp}
            onServed={onServed} onTicketsReady={onTicketsReady} onToPayment={onToPayment} onCourierPaid={onCourierPaid} onContinueAfterRejection={onContinueAfterRejection} onCancelOrder={onCancelOrder} />
        </div>
        {splitAnchor && showSplit && !splitDisabled && <SplitBillMenu anchor={splitAnchor} availableModes={splitModes}
          onClose={() => setSplitAnchor(null)} onSelect={onSplitOrder} />}
        {dialogs}
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-border pb-1.5">
        {order.orderSourceNameSnapshot && <p className="pb-1 text-xs text-text-secondary">
          {t('Источник заказа')} · {order.orderSourceNameSnapshot}
        </p>}
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-[15px] font-semibold leading-tight text-text-primary">
            <span className="shrink-0 whitespace-nowrap">{t('Заказ')} {displayOrderNumber(order.orderNumber)}</span>
            <span className="min-w-0 truncate text-[13px] font-normal text-text-muted">{orderPlaceLabel(order, t)}</span>
          </h2>
          {!showActions && <div className="min-w-0 max-w-[55%]">
            <OrderStatusBadges order={order} size="sm" />
          </div>}
          <div className="flex shrink-0 items-center gap-2 empty:hidden">
            {unclaimedQr && (
              <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                QR
              </span>
            )}
            {showActions && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setActionsOpen(true)}
                className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] font-medium before:absolute before:-inset-1 before:content-[''] text-text-secondary transition-colors hover:border-primary/50 hover:text-primary"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
                {t('Изменить')}
              </button>
            )}
            {moreActions.length > 0 && (
              <button type="button" aria-haspopup="dialog" aria-label={t('Действия с заказом')} title={t('Действия с заказом')}
                onClick={() => setMoreOpen(true)}
                className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-text-secondary transition-colors before:absolute before:-inset-1 before:content-[''] hover:border-primary/50 hover:text-primary">
                <IconEllipsis className="size-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {showActions && <div className="mt-1.5 flex min-w-0">
          <OrderStatusBadges order={order} size="sm" />
        </div>}
        {relatedChecks.length > 1 && <Select value={order.id} ariaLabel={t('Чеки стола')}
          className="mt-2 h-9 w-full max-w-52" disabled={submitting}
          options={relatedChecks.map((check) => ({ value: check.id, label: `${t('Чек')} ${displayOrderNumber(check.orderNumber)}` }))}
          onChange={onSelectCheck} />}
      </div>

      {/* Позиции — компактный список; радиальное меню блюда лежит поверх, вне прокрутки. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      {selection && (() => {
        const all = pickedCount > 0 && pickedCount === actionableItems.length;
        return <div className="flex shrink-0 items-center gap-2 border-b border-border py-2 motion-safe:animate-fade-in">
          <button type="button" role="checkbox" aria-checked={all ? true : pickedCount ? 'mixed' : false}
            onClick={() => pickAll(actionableItems, !all)}
            className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 pr-2 text-[15px] font-medium text-text-primary">
            <PickBox state={all ? true : pickedCount ? 'mixed' : false} />
            {t('Выделить все')}
          </button>
          <span className="ml-auto shrink-0 text-sm text-text-muted">{t('Выбрано')}: {pickedCount}</span>
          <button type="button" onClick={closeMenu} aria-label={t('Снять выделение')} title={t('Снять выделение')}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-background text-text-secondary transition-colors hover:text-text-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>;
      })()}
      <div ref={listRef} className={`no-scrollbar min-h-0 flex-1 overflow-y-auto pt-2 ${menuOpen ? 'pb-[152px]' : 'pb-2'}`}>
      <div ref={dishesRef} className="order-dishes">
        {(order.source === 'delivery' || order.source === 'pickup') && (
          <div className="mb-2 space-y-1 rounded-lg border border-border px-3 py-2 text-sm">
            <p className="break-words font-medium text-text-primary">{order.deliveryAddress || order.pickupTime}</p>
            <p className="flex flex-wrap gap-x-3 text-text-secondary">
              {order.deliveryCustomerName && <span>{order.deliveryCustomerName}</span>}
              {order.deliveryCustomerPhone && <a className="text-primary" href={`tel:${order.deliveryCustomerPhone}`}>{order.deliveryCustomerPhone}</a>}
            </p>
          </div>
        )}
        {order.comment && (
          <p className="mb-2 break-words rounded-lg bg-background px-3 py-2 text-sm text-text-secondary">
            {order.comment}
          </p>
        )}
        {(guests ? guests.flatMap((group) => group.items) : order.items).map((it) => {
          const guestHead = guests?.find((group) => group.items[0] === it);
          const rejected = it.status === 'rejected';
          const cancelled = it.status === 'cancelled';
          const waitingItem = waitingDecision && !rejected;
          const comment = safeComment(it.comment);
          const setParts = it.setComponents ?? [];
          const requested = pendingRequest(it.id);
          const clickable = itemActionable(it);
          const picked = !!selection?.includes(it.id) && clickable;
          const selected = selection ? picked : menuOpen && menuItemId === it.id;
          const hasExtra = setParts.length > 0 || comment || ((rejected || cancelled) && it.rejectReason) || waitingItem;
          return (
            <Fragment key={it.id}>
            {guestHead && (() => {
              const own = guestHead.items.filter(itemActionable);
              const count = own.filter((item) => selection?.includes(item.id)).length;
              const state = own.length > 0 && count === own.length ? true : count ? 'mixed' as const : false;
              const head = <><span className="flex min-w-0 items-center gap-2.5">
                {selection && own.length > 0 && <PickBox state={state} />}{t('Гость')} {guestHead.number}
              </span><span>{money(guestHead.sum)}</span></>;
              const style = `order-guest-head flex w-full items-center justify-between rounded-lg bg-background px-3 text-left text-sm font-semibold text-text-primary ${guestHead === guests![0] ? '' : 'order-guest-gap'}`;
              // While dishes are picked, the guest's bar picks all of the guest's dishes.
              return selection && own.length > 0
                ? <button type="button" role="checkbox" aria-checked={state} className={style} onClick={() => pickAll(own, state !== true)}>{head}</button>
                : <div className={style}>{head}</div>;
            })()}
            <button
              type="button"
              data-order-item={it.id}
              disabled={!clickable || submitting}
              role={selection ? 'checkbox' : undefined}
              aria-checked={selection ? picked : undefined}
              aria-haspopup={selection ? undefined : 'menu'}
              aria-expanded={selection ? undefined : selected}
              onPointerDown={(event) => startPress(event, it.id)}
              onPointerMove={movePress}
              onPointerUp={cancelPress}
              onPointerLeave={cancelPress}
              onPointerCancel={cancelPress}
              onContextMenu={(event) => {
                // Android shows its own menu on a long press; a right click picks the dish too.
                event.preventDefault();
                if (longPressed.current || !clickable || submitting) return;
                if (press.current) { cancelPress(); longPressed.current = true; }
                toggleItem(it.id);
              }}
              onClick={(event) => {
                if (longPressed.current && event.detail !== 0) { longPressed.current = false; return; }
                if (selection) toggleItem(it.id);
                else setMenuItemId(selected ? null : it.id);
              }}
              className={`order-dish w-full scroll-mb-[152px] select-none rounded-lg border px-3 text-left transition-colors [-webkit-touch-callout:none] ${
                rejected || cancelled
                  ? 'border-danger/30 bg-danger/5'
                  : waitingItem
                    ? 'border-warning/20 bg-warning/5'
                    : selected
                      ? 'border-primary bg-primary/[0.05]'
                      : clickable
                        ? 'border-border hover:border-primary/40 hover:bg-primary/[0.03] active:bg-primary/[0.06]'
                        : 'border-border'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                {selection && (clickable ? <PickBox state={picked} /> : <span aria-hidden className="w-[22px] shrink-0" />)}
                <span
                  className={`order-dish-text min-w-0 flex-1 truncate ${
                    rejected || cancelled ? 'text-danger line-through' : 'text-text-primary'
                  }`}
                >
                  {orderItemDisplayName(it)}
                </span>
                <span className="shrink-0 text-sm text-text-secondary">×{it.quantity}</span>
                <div className="flex flex-col items-end shrink-0 min-w-[80px]">
                  <span className="order-dish-text font-medium text-text-primary">
                    {money(it.finalPrice)}
                  </span>
                  {!rejected && !waitingItem && (it.status === 'ready' || it.status === 'served') && (
                    <span className="order-dish-note font-semibold text-green-600 mt-0.5">
                      ✓ {t('Готово')}
                    </span>
                  )}
                  {!rejected && !waitingItem && (it.status === 'cooking' || it.status === 'accepted') && (
                    <span className="order-dish-note font-medium text-text-muted mt-0.5">
                      {t('Готовится')}
                    </span>
                  )}
                  {cancelled && (
                    <span className="order-dish-note font-medium text-danger mt-0.5">
                      {t('Отменено')}
                    </span>
                  )}
                  {rejected && (
                    <span className="order-dish-note font-medium text-danger mt-0.5">
                      {t('Отказано')}
                    </span>
                  )}
                  {/* No status yet: the line is kept, so every dish is as tall as one with a status. */}
                  {(waitingItem || !['ready', 'served', 'cooking', 'accepted', 'cancelled', 'rejected'].includes(it.status)) && (
                    <span aria-hidden className="order-dish-note invisible mt-0.5">·</span>
                  )}
                </div>
              </div>
              {requested && !rejected && !cancelled && (
                <p className="mt-1 text-xs font-medium text-warning">{t(requested === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена')}</p>
              )}
              {!rejected && !cancelled && ((it.takeaway && !offsite) || it.packed) && (
                <p className="mt-1 flex flex-wrap gap-1.5">
                  {it.takeaway && !offsite && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{t('С собой')}</span>}
                  {it.packed && <span className="rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-600">{t('Упаковано')}</span>}
                </p>
              )}
              {it.modifierSelections?.map((option) => <p key={option.optionId} className="mt-1 text-sm text-text-secondary">
                {option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`}
              </p>)}
              {it.excludedIngredientNames?.map((name) => <p key={name} className="mt-1 text-sm text-warning">Без {name}</p>)}
              {hasExtra && (
                <div className="mt-1.5 text-xs">
                  {setParts.length > 0 && (
                    <div className="mb-1.5 space-y-1 rounded-lg border border-border/70 bg-white/70 px-2 py-1.5">
                      {setParts.map((sc) => {
                        const removed = sc.action === 'removed' || sc.status === 'cancelled';
                        const scRejected = sc.status === 'rejected';
                        const label = setComponentLabel(sc);
                        return (
                          <div key={sc.id} className="flex items-center gap-2">
                            <span
                              className={`min-w-0 flex-1 truncate ${
                                removed || scRejected ? 'text-danger line-through' : 'text-text-secondary'
                              }`}
                            >
                              {label.final ? (
                                <>
                                  <span className="text-text-muted line-through">{label.original}</span>
                                  <span className="mx-1 text-text-muted">&gt;</span>
                                  <span className="font-medium text-primary">{label.final}</span>
                                </>
                              ) : (
                                label.original
                              )}
                            </span>
                            {sc.quantity > 1 && (
                              <span className="shrink-0 text-[11px] text-text-muted">×{sc.quantity}</span>
                            )}
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${itemStatusClass(sc.status)}`}
                            >
                              {itemStatusText(sc.status, t)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {comment && <p className="text-text-muted">{comment}</p>}
                  {rejected && it.rejectReason && <p className="text-danger">{t('Отказ')}: {it.rejectReason}</p>}
                  {cancelled && it.rejectReason && <p className="text-danger">{t('Причина')}: {it.rejectReason}</p>}
                  {waitingItem && <p className="text-warning">{t('Ожидает решения клиента')}</p>}
                </div>
              )}
            </button>
            </Fragment>
          );
        })}
      </div>
      </div>
      <RadialMenu open={menuOpen} overhang={40} onClose={closeMenu} onAction={runMenuAction}
        hidden={{ pack: !canPack, status: offsite }}
        disabled={{ cancel: closed || fixedComposition || menuTargets.some((item) => cancellationPending(item.id)),
          pack: menuTargets.length > 0 && menuTargets.every((item) => item.packed), move: !canMove }} />
      </div>

      {/* Низ */}
      <div className="shrink-0 border-t border-border pt-3">
        {Number(order.deliveryFee) > 0 && <div className="mb-1 flex items-center justify-between text-sm text-text-secondary">
          <span>{t('Доставка')}</span><span>{money(order.deliveryFee ?? 0)}</span>
        </div>}
        {order.packagingCharges?.map((line) => <div key={line.name} className="mb-1 flex items-center justify-between text-sm text-text-secondary">
          <span>{t('Упаковка')}: {line.name} × {Number(line.quantity)}</span><span>{money(line.amount)}</span>
        </div>)}
        <div className="flex items-center justify-between">
          <span className="text-[15px] font-medium text-text-secondary">{t('Итого')}</span>
          <span className="text-xl font-semibold text-text-primary">{money(order.finalAmount)}</span>
        </div>

        <div className="mt-3">
          {closed && !unclaimedQr && (
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-background px-3 py-2 text-sm text-text-secondary">
              <InfoIcon />
              <span>{t('Заказ оплачен. Через «Изменить» можно упаковать блюда, отправить заявку на смену статуса или возврат.')}</span>
            </div>
          )}
          {unclaimedQr && (
            <div className="mb-3 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary">
              {t('Этот QR-заказ видят все официанты. Нажмите «Взять заказ», чтобы закрепить его за собой.')}
            </div>
          )}
          {showSplit && (
            <div className="mb-2 flex gap-2">
              {canPrintBill && <button type="button"
                className="btn btn-lg min-w-0 flex-1 border border-primary bg-white px-2 font-medium text-primary hover:bg-primary/5"
                disabled={preliminaryPending} onClick={onPreliminaryReceipt}>
                {preliminaryPending ? <Spinner /> : <><IconPrinter />{t('Счёт')}</>}
              </button>}
              {showSplit && <button type="button"
                className="btn btn-lg min-w-0 flex-1 border border-primary bg-white px-2 font-medium text-primary hover:bg-primary/5"
                disabled={splitDisabled} aria-haspopup="dialog" aria-expanded={!!splitAnchor}
                onClick={(event) => setSplitAnchor(splitAnchor ? null : event.currentTarget)}>
                <IconSplit className="size-[18px]" aria-hidden="true" />
                {t('Разделить счёт')}
              </button>}
            </div>
          )}
          {splitAnchor && showSplit && !splitDisabled && <SplitBillMenu anchor={splitAnchor} availableModes={splitModes}
            onClose={() => setSplitAnchor(null)} onSelect={onSplitOrder} />}
          <ActionButton
            order={order}
            submitting={submitting}
            claimPending={claimPending}
            onClaimQr={onClaimQr}
            onPickedUp={onPickedUp}
            onServed={onServed}
            onTicketsReady={onTicketsReady}
            onToPayment={onToPayment}
            onCourierPaid={onCourierPaid}
            onHandover={onHandover}
            onContinueAfterRejection={onContinueAfterRejection}
            onCancelOrder={onCancelOrder}
            leading={canPrintBill && !showSplit ? (compact) => <button type="button"
              className={`btn btn-lg border border-primary bg-white font-medium text-primary hover:bg-primary/5 ${compact ? 'shrink-0 px-4' : 'w-full px-2'}`}
              disabled={preliminaryPending} onClick={onPreliminaryReceipt}>
              {preliminaryPending ? <Spinner /> : compact ? t('Счёт') : <><IconPrinter />{t('Счёт')}</>}
            </button> : undefined}
          />
        </div>
      </div>
      {dialogs}
      {moreOpen && <ActionSheet title={`${t('Заказ')} ${displayOrderNumber(order.orderNumber)} · ${orderPlaceLabel(order, t)}`}
        actions={moreActions} onClose={() => setMoreOpen(false)} />}
    </div>
  );
}

function SelectedItems({ items }: { items: Order['items'] }) {
  return (
    <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border bg-background px-3 py-2">
      {items.map((item) => <div key={item.id} className="flex justify-between gap-3">
        <span className="min-w-0 truncate font-medium text-text-primary">{orderItemDisplayName(item)}</span>
        <span className="shrink-0 text-sm text-text-muted">×{item.quantity} · {money(item.finalPrice)}</span>
      </div>)}
    </div>
  );
}

function PartialRejectionPanel({
  order,
  submitting,
  onContinueAfterRejection,
  onReplaceRejectedItem,
  onRemoveRejectedItem,
  onCancelOrder,
}: {
  order: Order;
  submitting: boolean;
  onContinueAfterRejection: () => void;
  onReplaceRejectedItem: (item: Order['items'][number]) => void;
  onRemoveRejectedItem: (item: Order['items'][number]) => void;
  onCancelOrder: () => void;
}) {
  const t = useT();
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const rejectedItems = order.items.filter(
    (item) =>
      item.status === 'rejected' &&
      (item.rejectionDecision === undefined || item.rejectionDecision === null || item.rejectionDecision === 'pending'),
  );
  const activeTotal = activeItems.reduce((sum, item) => sum + Number(item.finalPrice), 0);

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-1 pb-1.5 pt-0.5">
        <div className="min-w-0">
          <h2 className="truncate text-[18px] font-semibold leading-tight text-text-primary sm:text-[20px]">
            {t('Заказ')} {displayOrderNumber(order.orderNumber)}
            <span className="ml-2 text-[14px] font-normal text-text-muted">{orderPlaceLabel(order, t)}</span>
          </h2>
        </div>
        <span className="shrink-0 rounded-lg border border-danger/25 bg-danger/5 px-2.5 py-1 text-[12px] font-medium text-danger">
          {t('Отказ кухни')}
        </span>
      </div>

      <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-1 py-2.5">
        <section>
          <h3 className="mb-2 text-[15px] font-semibold text-text-primary">{t('1. Активные блюда')}</h3>
          <div className="space-y-2">
            {activeItems.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-lg border border-border bg-white px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-text-primary">
                  {orderItemDisplayName(item)}
                </span>
                <span className="w-9 shrink-0 text-right text-[13px] text-text-muted">×{item.quantity}</span>
                <span className="w-[72px] shrink-0 text-right text-[16px] font-semibold text-text-primary">
                  {money(item.finalPrice)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-[15px] font-semibold text-text-primary">{t('2. Требуют решения')}</h3>
          <div className="space-y-2">
            {rejectedItems.map((item) => (
              <div key={item.id} className="rounded-lg border border-danger/25 bg-danger/[0.04] px-3 py-2">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-text-muted line-through">
                    {orderItemDisplayName(item)}
                  </span>
                  <span className="w-8 shrink-0 text-right text-[13px] font-semibold text-text-primary">×{item.quantity}</span>
                  <span className="w-16 shrink-0 text-right text-[15px] font-semibold text-text-primary">
                    {money(item.finalPrice)}
                  </span>
                  <span className="shrink-0 text-[12px] font-medium text-danger">{t('Отказано')}</span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    className="h-8 rounded-lg border border-primary px-3.5 text-[13px] font-semibold text-primary transition-colors hover:bg-primary/5 disabled:opacity-50"
                    disabled={submitting}
                    onClick={() => onReplaceRejectedItem(item)}
                  >
                    {t('Заменить')}
                  </button>
                  <button
                    className="h-8 rounded-lg border border-danger/60 px-3.5 text-[13px] font-semibold text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
                    disabled={submitting}
                    onClick={() => onRemoveRejectedItem(item)}
                  >
                    {t('Убрать')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="border-y border-border py-3">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-medium text-text-primary">{t('Итого')}</span>
            <span className="text-[22px] font-semibold text-text-primary">{money(activeTotal)}</span>
          </div>
        </div>

        <section className="space-y-2">
          <h3 className="text-[15px] font-semibold text-text-primary">{t('3. Решение')}</h3>
          <div className="flex items-center gap-2.5 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-[13px] leading-5 text-warning">
            <WarningIcon />
            <span>{t('Кухня отказала часть заказа. Решите по каждой отказанной позиции.')}</span>
          </div>
          <button
            className="btn-primary h-11 w-full rounded-xl text-[15px] font-semibold"
            disabled={submitting}
            onClick={onContinueAfterRejection}
          >
            {submitting ? <Spinner /> : t('Продолжить без отказанных блюд')}
          </button>
          <button
            className="h-9 w-full rounded-xl text-[14px] font-medium text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
            disabled={submitting}
            onClick={onCancelOrder}
          >
            {t('Отменить весь заказ')}
          </button>
        </section>
      </div>
    </div>
  );
}

function ActionButton({
  order,
  submitting,
  claimPending,
  onClaimQr,
  onPickedUp,
  onServed,
  onTicketsReady,
  onToPayment,
  onCourierPaid,
  onHandover,
  onContinueAfterRejection,
  onCancelOrder,
  leading,
  tile,
}: {
  order: Order;
  submitting: boolean;
  claimPending?: boolean;
  onClaimQr?: () => void;
  onPickedUp: () => void;
  onServed: () => void;
  /** Заказ Atlas с кухни без планшета: готовность отмечает касса, и Atlas зовёт курьера. */
  onTicketsReady?: () => void;
  onToPayment?: () => void;
  /** Заказ Atlas с оплатой курьеру: курьер отдаёт кассиру наличные, забирая заказ. */
  onCourierPaid?: () => void;
  /** Заказ Atlas ждёт курьера: кассир вводит код выдачи, который называет курьер. */
  onHandover?: () => void;
  onContinueAfterRejection: () => void;
  onCancelOrder: () => void;
  /** Button shown before the action: compact beside a single action, full width otherwise. */
  leading?: (compact: boolean) => ReactNode;
  /** The cash desk: the action is one wide tile, a state is a plain tile. */
  tile?: boolean;
}) {
  const t = useT();
  const [actionCooldown, setActionCooldown] = useState(0);
  const inRow = (node: ReactNode) => leading
    ? <div className="flex items-stretch gap-2">{leading(true)}<div className="min-w-0 flex-1">{node}</div></div>
    : node;
  const above = (node: ReactNode) => leading ? <div className="space-y-2">{leading(false)}{node}</div> : node;
  const alone = leading?.(false) ?? null;
  const s = order.status;
  const delivery = order.source === 'delivery';
  const needsCourier = delivery && Boolean(order.externalOrderId || order.deliveryAddress);
  const spin = submitting ? <Spinner /> : null;
  const unclaimedQr = order.source === 'qr' && !order.waiter;
  const waitingDecision = s === 'partially_rejected' && order.requiresWaiterDecision;
  // Кухонная/барная логика — только по позициям, реально отправленным на станцию.
  // Позиции «Без отправки» (prepStation === 'none') не участвуют в кухне/баре.
  const stationItems = order.items.filter((item) => item.prepStation !== 'none');
  const hasReadyStationItem = stationItems.some((item) => item.status === 'ready');
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const allActiveItemsServed = activeItems.length > 0 && activeItems.every((item) => item.status === 'served');
  // Цеха только с бегунками готовность не отмечают: их блюда подают, не дожидаясь кухни.
  const tickets = ticketDishes(order, usePreparationStations().data);
  const cooldownActive = actionCooldown > 0;
  // The next step of an order is blue on the cash desk: green is kept for taking the money.
  const action = tile ? 'pos-tile pos-tile--grow pos-tile--accent' : 'btn-primary btn-lg w-full font-semibold';
  const state = (text: string) => <div className="pos-tile pos-tile--grow" role="status">{text}</div>;

  useEffect(() => {
    if (!cooldownActive) return;
    const id = window.setTimeout(() => setActionCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldownActive, actionCooldown]);

  useEffect(() => {
    setActionCooldown(0);
  }, [order.id]);

  function runProtectedAction(action: () => void) {
    setActionCooldown(5);
    action();
  }

  if (unclaimedQr) {
    return inRow(
      <button className={action} disabled={claimPending || submitting} onClick={onClaimQr}>
        {claimPending ? <Spinner /> : t('Взять заказ')}
      </button>
    );
  }

  if (waitingDecision) {
    return above(
      <div className="space-y-2.5">
        <div className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
          {t('Кухня отказала часть заказа. Уточните у клиента, что делать дальше.')}
        </div>
        <button className={action} disabled={submitting} onClick={onContinueAfterRejection}>
          {spin ?? t('Продолжить без отказанного блюда')}
        </button>
        <button className="btn-danger btn-lg w-full font-semibold" disabled={submitting} onClick={onCancelOrder}>
          {t('Отменить весь заказ')}
        </button>
      </div>
    );
  }

  // Заказ Atlas: курьер сам отмечает в Atlas, что забрал и доставил заказ, оплату доставки ведёт Atlas. Кассир
  // только выдаёт клиенту заказ самовывоза — отметка уходит в Atlas; самовывоз наличными затем оплачивают здесь.
  if (isAtlasOrder(order) && order.source === 'pickup' && s === 'ready') {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive} onClick={() => runProtectedAction(onServed)}>
        {cooldownActive ? actionCooldown : spin ?? t('Выдан клиенту')}
      </button>
    );
  }
  // Курьер Atlas забирает заказ только по коду выдачи, который называет кассиру. На кассе это плитка внизу.
  if (onHandover && !tile && awaitsAtlasCourier(order)) {
    return inRow(
      <button className={action} disabled={submitting} onClick={onHandover}>{t('Выдать по коду')}</button>
    );
  }
  if (isAtlasOrder(order) && delivery && ['ready', 'picked_up', 'served', 'waiting_payment'].includes(s)) {
    // С оплатой курьеру курьер выкупает заказ: забирая его, отдаёт кассиру наличные. На кассе это плитка оплаты.
    if (onCourierPaid && !tile) {
      return inRow(
        <button className="btn btn-lg w-full bg-success font-semibold text-white hover:opacity-90" disabled={submitting || cooldownActive} onClick={() => runProtectedAction(onCourierPaid)}>
          {cooldownActive ? actionCooldown : spin ?? `${t('Курьер оплатил')} ${money(order.finalAmount)}`}
        </button>
      );
    }
    const courier = order.externalPayment === 'courier';
    const text = s === 'ready' ? 'Ждёт курьера Atlas' : s === 'picked_up' ? 'Курьер Atlas везёт заказ'
      : courier ? 'Ждёт оплаты от курьера' : 'Закроется, когда курьер отметит доставку';
    if (tile) return state(t(text));
    return inRow(
      <div className="flex h-full min-h-12 items-center justify-center gap-2 rounded-xl bg-background px-3 py-2 text-sm leading-tight text-text-muted">
        <InfoIcon />
        <span>{t(text)}</span>
      </div>
    );
  }

  if (tickets.any && isAtlasOrder(order) && onTicketsReady) {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive} onClick={() => runProtectedAction(onTicketsReady)}>
        {cooldownActive ? actionCooldown : spin ?? t('Заказ готов')}
      </button>
    );
  }
  if (tickets.servable && !isAtlasOrder(order)) {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive}
        onClick={() => runProtectedAction(needsCourier ? onPickedUp : onServed)}>
        {cooldownActive ? actionCooldown : spin ?? t(needsCourier ? 'Передать курьеру' : delivery || order.source === 'pickup' ? 'Выдать заказ' : 'Вынес гостям')}
      </button>
    );
  }

  // «Забрал с кухни» — только если есть готовая позиция, реально отправленная на станцию.
  if (
    !delivery && order.source !== 'pickup' && hasReadyStationItem &&
    !['paid', 'cancelled', 'rejected', 'waiting_payment', 'picked_up', 'served', 'ready'].includes(s)
  ) {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive} onClick={() => runProtectedAction(onPickedUp)}>
        {cooldownActive ? actionCooldown : spin ?? t('Забрал с кухни')}
      </button>
    );
  }

  // Заказ готов (ready) — независимо от того, есть ли кухонные позиции, показываем «Вынес гостям».
  if (s === 'ready') {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive}
        onClick={() => runProtectedAction(needsCourier ? onPickedUp : onServed)}>
        {cooldownActive ? actionCooldown : spin ?? t(needsCourier ? 'Передать курьеру' : delivery || order.source === 'pickup' ? 'Выдать заказ' : 'Вынес гостям')}
      </button>
    );
  }

  if (s === 'sent_to_kitchen' || s === 'accepted_by_kitchen' || s === 'cooking' || s === 'partially_rejected') {
    if (tile) return state(`${t(ORDER_STATUS[s].label)} - ${t('ожидаем кухню')}`);
    return inRow(
      <div className="flex h-full min-h-12 items-center justify-center gap-2 rounded-xl bg-background px-3 py-2 text-sm leading-tight text-text-muted">
        <InfoIcon />
        <span>{t(ORDER_STATUS[s].label)} - {t('ожидаем кухню')}</span>
      </div>
    );
  }
  if (s === 'picked_up') {
    return inRow(
      <button className={action} disabled={submitting || cooldownActive} onClick={() => runProtectedAction(onServed)}>
        {cooldownActive ? actionCooldown : spin ?? t(delivery ? 'Отметить доставленным' : 'Вынес гостям')}
      </button>
    );
  }
  if (s === 'served') {
    // The cash desk takes the payment with its own «Оплата» button.
    if (tile) return state(t(allActiveItemsServed ? ORDER_STATUS[s].label : 'Есть неподанные блюда'));
    if (!onToPayment) return alone;
    return (
      <div className="space-y-2">
        {!allActiveItemsServed && (
          <div className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
            {t('Нельзя перейти к оплате: есть неподанные блюда.')}
          </div>
        )}
        {inRow(<button
          className={action}
          disabled={submitting || cooldownActive || !allActiveItemsServed}
          onClick={() => runProtectedAction(onToPayment)}
        >
          {cooldownActive ? actionCooldown : spin ?? t('Перейти к оплате')}
        </button>)}
      </div>
    );
  }
  if (s === 'waiting_payment') {
    if (tile) return state(t('Ожидает оплаты'));
    if (onToPayment) {
      return inRow(
        <button type="button" className={action} disabled={submitting} onClick={onToPayment}>
          {spin ?? t('Перейти к оплате')}
        </button>
      );
    }
    return inRow(
      <div className="flex h-full items-center justify-center rounded-xl bg-purple-50 py-3 text-center text-sm text-purple-600">
        {t('Ожидает оплаты')}
      </div>
    );
  }
  if (s === 'rejected') {
    if (tile) return state(t('Кухня отказала в заказе'));
    return inRow(
      <div className="flex h-full items-center justify-center rounded-xl bg-danger/5 py-3 text-center text-sm text-danger">
        {t('Кухня отказала в заказе')}
      </div>
    );
  }
  return tile ? state(t(ORDER_STATUS[s].label)) : alone;
}
