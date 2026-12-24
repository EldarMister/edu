import { useReceiptPrinter } from './useReceiptPrinter';
import { guestGroups } from './GuestParts';
import { ModifierSummary } from '@/components/ModifierSummary';
import { usePermissions } from '@/hooks/usePermissions';
import { ActivityIndicator, ScrollView, View, SafeAreaView } from '@/components/themed';
import React, { useState } from 'react';
import { Linking, StyleSheet, useWindowDimensions, Vibration, type ScrollViewInstance } from 'react-native';
import { Text, TextInput } from '@/components/typography';

import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Svg, { Path } from 'react-native-svg';
import { FastPressable } from '@/components/FastPressable';
import { Button, EmptyState, Loading } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { OrderStatusBadges } from '@/components/StatusBadge';
import { NumberTicker } from '@/components/NumberTicker';
import { cardShadow, colors, fontSize, radius, spacing } from '@/theme';
import { ORDER_STATUS } from '@/theme/status';
import { useNotifications } from '@/store/notifications';
import {
  useActiveOrders,
  useAtlasComplete,
  useAtlasCourierPaid,
  useHalls,
  useOrderDetails,
  useCallAdministrator,
  useCancelOrder,
  useCancelReadyItem,
  useClaimQrOrder,
  usePickedUp,
  useRemoveRejectedItem,
  useServed,
  useToPayment,
  useResolvePartialRejection,
  useCreateReceiptPrintRequest,
  useLastClosedOrder,
  useRequestItemStatus,
  useUpdateItemsService,
  fetchReceipt,
  type ItemServicePatch,
} from '@/services/api/waiter';
import { orderCartDestination, useCart } from '@/store/cart';
import { useReceiptPrint } from '@/store/receiptPrint';
import { useReplacement } from '@/store/replacement';
import { usePublicSettings } from '@/services/api/settings';
import { waiterItemPermission, waiterOrderPermission } from '@/lib/order-permissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { isAxiosError } from 'axios';
import { TerminalOrderRefunds } from '@/features/refunds/OrderRefunds';
import { OrderRefundForm } from '@/features/refunds/RefundDialogs';
import { usePendingItemCancellations, useRequestItemCancellation } from '@/features/requests/itemCancellations';
import { useAuth } from '@/store/auth';
import { displayOrderNumber, money } from '@/utils/format';
import { tableLabel } from '@/utils/floorPlan';
import { PaymentSheet } from './PaymentSheet';
import { SplitOrderSheet } from './SplitOrderSheet';
import { canSplitOrder, orderCheckFamily } from './splitOrderPlan';
import { canSplitAmount, type AmountSplitMode, type SplitMode } from './splitBillModel';
import { SplitBillMenu } from './SplitBillMenu';
import { InsufficientPermissionsSheet } from './InsufficientPermissionsSheet';
import type { OrdersStackParamList } from '@/navigation/types';
import { RadialMenu, type RadialAction } from './RadialMenu';
import { PackagingSheet } from './PackagingSheet';
import { ItemActionsSheet, type ItemsAction } from './ItemActionsSheet';
import { canRequestPreliminaryBill, isOffsite, orderLocation } from './orderRules';
import { useStartOrderEdit } from './useStartOrderEdit';
import type { Order, OrderItem, OrderItemStatus, OrderSetComponent } from '@/types';
import { useTerminalCheckoutOpen } from '@/store/terminal';
import { useCanTakePayment } from '@/hooks/useTerminalRoles';
import { awaitsAtlasCourier, courierMayPay, externalPaymentLabel, isAtlasOrder } from '@/lib/atlasOrder';
import { useAtlasHandoverDialog } from './AtlasHandoverDialog';
import { MoveItemsSheet, type MoveResult } from './MoveItemsSheet';
import { PosMoveItems } from './pos/PosMoveItems';
import { StateTile, StepTile } from './pos/PosParts';

type R = RouteProp<OrdersStackParamList, 'OrderDetail'>;
const ITEM_CANCEL_REASONS = ['Клиент передумал', 'Ошибка официанта', 'Другое'] as const;
const DEFAULT_ITEM_CANCEL_REASON = ITEM_CANCEL_REASONS[0];
type AdministratorTarget = { items?: OrderItem[] };
// Радиальное меню стоит поверх нижней части списка: снизу оставляем место, чтобы выбранное блюдо не пряталось под кнопками.
const MENU_ROOM = 152;
// PWA OrderPanel: a long order shrinks its dishes to fit the screen, down to a finger-sized row (density 1); past
// that the list scrolls. A first guess of how much each part gives when fully shrunk; the measured slope wins.
const DISH_SHRINK = 9;
const GUEST_SHRINK = 10;
const GAP_SHRINK = 2;
const FIT_PASSES = 6;
const shrink = (from: number, by: number, density: number) => from - by * density;

/** A sent order for the wide cash desk, which draws it its own way (pos/PosOrder, pos/PosOrderDetails) over the rules of this screen. */
export type DetailApi = {
  order: Order;
  /** The checks the order was split into. */
  checks: Order[];
  openCheck: (check: Order) => void;
  busy: boolean;
  /** The last closed order: packaging, a request for another status or a refund. */
  closed: boolean;
  offsite: boolean;
  unclaimedQr: boolean;
  fixedComposition: boolean;
  canPack: boolean;
  canMove: boolean;
  actionable: OrderItem[];
  pending: (itemId: string) => 'cancel' | 'status' | undefined;
  runItems: (action: ItemsAction, items: OrderItem[]) => void;
  setTakeaway: (items: OrderItem[], takeaway: boolean) => void;
  edit: () => void;
  splitModes: SplitMode[];
  split: (mode: SplitMode) => void;
  pay: () => void;
  courierPaid?: () => void;
  /** The next step of the order, or its state while there is none. */
  step: React.ReactNode;
  /** The kitchen refused a dish: what to do with it, in place of the actions. */
  decision: React.ReactNode;
};
export type DetailHost = {
  orderId: string;
  render: (detail: DetailApi) => React.ReactNode;
  /** Shown while the order is loading or when it is gone. */
  empty: React.ReactNode;
  onClose: () => void;
  /** Another cashier's cash shift is open: says so and answers true. */
  paymentBlocked: () => boolean;
};

/** Порт PWA OrderPanel: подробный заказ терминала. */
export function OrderDetailScreen({ pos }: { pos?: DetailHost } = {}) {
  const route = useRoute<R>();
  const t = useT();
  const navigation = useNavigation<any>();
  // PWA WaiterApp: from 768px an opened order is a centred max-w-xl card (radius 16, border/60, shadow-card).
  const wideDetail = useWindowDimensions().width >= 768 && !pos;
  const orderId = pos?.orderId ?? route.params.orderId;
  const orders = useActiveOrders();
  const settings = usePublicSettings();
  const policies = settings.data?.waiterOrderPermissions;
  // PWA: without packaging in the warehouse there is nothing to pack into, so no «Упаковать».
  const canPack = settings.data?.hasPackaging !== false;
  const { canAction, canOwnerOperation } = usePermissions();
  const owner = useAuth((state) => state.user?.role === 'OWNER');
  // PWA canTakePayment: «Кто принимает оплату» — пока оплату принимает касса, простой официант только обслуживает.
  const canAcceptPayment = useCanTakePayment();
  const canPrint = canAction('printReceipts');
  const canRequestPrint = canAction('requestReceiptPrints');
  const printReceipt = useReceiptPrinter();
  // The print window of this order is open: «Счёт» waits like it does for a request to the administrator.
  const [printingDirect, setPrintingDirect] = useState(false);
  const activeOrder = orders.data?.find((o) => o.id === orderId) ?? null;
  const details = useOrderDetails(orderId, orders.isFetched && !activeOrder);
  // PWA WaiterApp: из оплаченных официант работает только с последним закрытым заказом; он обновляется сразу после упаковки.
  const waiterRole = useAuth((state) => state.user?.role === 'WAITER');
  const lastClosed = useLastClosedOrder(waiterRole).data ?? null;
  const order = activeOrder ?? (lastClosed?.id === orderId ? lastClosed : null) ?? details.data ?? null;

  const pickedUp = usePickedUp();
  const served = useServed();
  const atlasComplete = useAtlasComplete();
  const atlasCourierPaid = useAtlasCourierPaid();
  // На кассе код вводят из её же окна: плитка «Выдать по коду» есть и в заказе, и на экране заказов.
  const handover = useAtlasHandoverDialog();
  const halls = useHalls();
  const toPayment = useToPayment();
  const resolve = useResolvePartialRejection();
  const removeRejected = useRemoveRejectedItem();
  const cancelReadyItem = useCancelReadyItem();
  const cancelOrder = useCancelOrder();
  const claimQr = useClaimQrOrder();
  const print = useCreateReceiptPrintRequest();
  const administratorCall = useCallAdministrator();
  const requestCancellation = useRequestItemCancellation();
  const updateItemsService = useUpdateItemsService();
  const requestItemStatus = useRequestItemStatus();
  // Оплаченный заказ официант видит только последний закрытый: упаковка, заявки на статус и возврат.
  const pendingCancellations = usePendingItemCancellations(order && !['cancelled', 'rejected'].includes(order.status)
    && !(order.source === 'qr' && !order.waiter) ? order.id : undefined);
  const selectTable = useCart((s) => s.selectTable);
  const startOrderEdit = useStartOrderEdit();
  const beginPrint = useReceiptPrint((s) => s.begin);
  const setReplacementTarget = useReplacement((s) => s.setTarget);
  const [payOpen, setPayOpen] = useState(false);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [paymentSplitMode, setPaymentSplitMode] = useState<AmountSplitMode>();
  const [splitOrder, setSplitOrder] = useState<Order | null>(null);
  // «Перенести на другой стол»: блюда, отмеченные заранее (PWA moveItems).
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  useTerminalCheckoutOpen((payOpen && canAcceptPayment) || !!splitOrder);
  const [cancelIds, setCancelIds] = useState<string[]>([]);
  const [menuItemId, setMenuItemId] = useState<string | null>(null);
  // PWA OrderPanel: a long press turns the list into checkboxes (Poster); null — dishes open the menu one by one.
  const [selection, setSelection] = useState<string[] | null>(null);
  const [statusIds, setStatusIds] = useState<string[]>([]);
  const [packIds, setPackIds] = useState<string[]>([]);
  const [actionsOpen, setActionsOpen] = useState(false);
  // Заявка на возврат: id блюда, '' — весь остаток заказа, null — закрыта.
  const [refundItemId, setRefundItemId] = useState<string | null>(null);
  const listRef = React.useRef<ScrollViewInstance>(null);
  const itemLayouts = React.useRef<Record<string, { y: number; height: number }>>({});
  const listViewport = React.useRef({ height: 0, offset: 0 });
  const [density, setDensity] = useState(0);
  const fit = React.useRef({ density: 0, room: 0, height: 0, key: '', passes: 0, resizing: false,
    last: null as null | { density: number; height: number } });
  const [cancelReason, setCancelReason] = useState<string>(DEFAULT_ITEM_CANCEL_REASON);
  const [cancelOther, setCancelOther] = useState('');
  const [actionCooldown, setActionCooldown] = useState(0);
  const [administratorTarget, setAdministratorTarget] = useState<AdministratorTarget | null>(null);
  const push = useNotifications((s) => s.push);

  const onError = (e: unknown) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() });
  const navigateToMenu = React.useCallback(() => {
    if (pos) return;
    requestIdleCallback(() => {
      navigation.getParent()?.navigate('Menu');
    });
  }, [navigation, pos]);

  React.useEffect(() => {
    if (order) setPaymentOrder(order);
  }, [order]);

  React.useEffect(() => {
    if (actionCooldown <= 0) return undefined;
    const id = setTimeout(() => setActionCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(id);
  }, [actionCooldown]);

  React.useEffect(() => {
    setActionCooldown(0);
    setCancelIds([]);
    setMenuItemId(null);
    setSelection(null);
    setStatusIds([]);
    setPackIds([]);
    setActionsOpen(false);
    setRefundItemId(null);
    setSplitOrder(null);
    setMoveIds(null);
    setAdministratorTarget(null);
  }, [order?.id]);

  React.useEffect(() => {
    if (administratorTarget) { setCancelIds([]); setMenuItemId(null); setSelection(null); }
  }, [administratorTarget]);

  // PWA закрывает панель заказа при смене вкладки; здесь экран остаётся в стеке — закрываем меню блюда,
  // иначе скрытое меню перехватит системную «назад» на другой вкладке.
  useFocusEffect(React.useCallback(() => () => { setMenuItemId(null); setSelection(null); }, []));

  // Выбранное блюдо не должно прятаться под кнопками меню (PWA scrollIntoView block: 'nearest').
  React.useEffect(() => {
    if (!menuItemId) return undefined;
    const id = requestAnimationFrame(() => {
      const layout = itemLayouts.current[menuItemId];
      const { height, offset } = listViewport.current;
      if (!layout || !height) return;
      const visibleBottom = offset + height - MENU_ROOM;
      if (layout.y + layout.height > visibleBottom) listRef.current?.scrollTo({ y: layout.y + layout.height - height + MENU_ROOM, animated: true });
      else if (layout.y < offset) listRef.current?.scrollTo({ y: layout.y, animated: true });
    });
    return () => cancelAnimationFrame(id);
  }, [menuItemId]);

  function openSplitItems(target: Order) {
    if (!canAcceptPayment || !canSplitOrder(target)) return;
    setPayOpen(false);
    setSplitOrder(target);
  }

  function openFamilyCheck(check: Order) {
    setPayOpen(false);
    setPaymentOrder(null);
    selectTable(orderCartDestination(check), check.id);
    if (!pos) navigation.replace('OrderDetail', { orderId: check.id, fromSplitFamily: true });
  }

  function openPayment(target: Order, splitMode?: AmountSplitMode) {
    setPaymentSplitMode(splitMode);
    setPaymentOrder(target);
    setPayOpen(true);
  }

  // PWA goToPayment: ожидающий оплаты заказ открывается сразу, иначе — перевод в «Ожидает оплаты».
  function goToPayment(target: Order, splitMode?: AmountSplitMode) {
    if (!canAcceptPayment || pos?.paymentBlocked()) return;
    if (target.status === 'waiting_payment') {
      openPayment(target, splitMode);
      return;
    }
    toPayment.mutate(target.id, { onError, onSuccess: (updated) => openPayment(updated, splitMode) });
  }

  const paymentTarget = paymentOrder ?? order;

  // После оплаты заказ сразу исчезает из active-запроса. Sheet должен
  // оставаться на той же позиции в дереве, иначе React размонтирует его в
  // момент показа экрана успеха и создаст заново обычный лист оплаты.
  const paymentSheet = (
    <PaymentSheet
      order={paymentTarget}
      visible={payOpen && canAcceptPayment}
      initialSplitMode={paymentSplitMode}
      onClose={() => setPayOpen(false)}
      onSplitItems={paymentTarget && canSplitOrder(paymentTarget) ? openSplitItems : undefined}
      onPaid={() => {
        setPayOpen(false);
        setPaymentOrder(null);
        const next = paymentTarget && orderCheckFamily(paymentTarget, orders.data ?? [])
          .find((candidate) => candidate.id !== paymentTarget.id);
        if (next) openFamilyCheck(next);
        else {
          // A paid table with nothing new in its draft is let go, so the menu does not open on it; a draft keeps the table.
          if (paymentTarget && !isOffsite(paymentTarget.source) && useCart.getState().activeOrderId === paymentTarget.id
            && !useCart.getState().leaveClosedOrder(paymentTarget.id)) {
            selectTable(orderCartDestination(paymentTarget));
          }
          if (pos) pos.onClose();
          else navigation.getParent()?.navigate('Tables');
        }
      }}
    />
  );

  if (!order) {
    return (
      <SafeAreaView style={pos ? styles.till : styles.safe} edges={[]}>
        {paymentSheet}
        {handover.node}
        {pos ? pos.empty : !payOpen ? (
          orders.isLoading || details.isLoading
            ? <Loading />
            : <EmptyState text="Заказ не найден" />
        ) : null}
      </SafeAreaView>
    );
  }

  const unclaimedQr = order.source === 'qr' && !order.waiter;
  // Оплаченный (последний закрытый) заказ открывается отдельно, без чеков стола.
  const family = order.status === 'paid' ? [] : orderCheckFamily(order, orders.data ?? []);
  const busy = pickedUp.isPending || served.isPending || toPayment.isPending || resolve.isPending || claimQr.isPending
    || atlasComplete.isPending || atlasCourierPaid.isPending
    || removeRejected.isPending || cancelReadyItem.isPending || cancelOrder.isPending
    || updateItemsService.isPending || requestItemStatus.isPending;
  const cooldownActive = actionCooldown > 0;
  const stationItems = order.items.filter((item) => item.prepStation !== 'none');
  const hasReadyStationItem = stationItems.some((item) => item.status === 'ready');
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const allActiveItemsServed = activeItems.length > 0 && activeItems.every((item) => item.status === 'served');
  const billCorrection = !['paid', 'cancelled', 'rejected'].includes(order.status);
  // Другие оплаченные заказы (из пуша, вчерашние) только для просмотра: сервер разрешает менять лишь последний закрытый.
  const closed = order.status === 'paid' && lastClosed?.id === order.id;
  const offsite = isOffsite(order.source);
  // PWA OrderPanel: a table order taken guest by guest shows each guest's dishes under their number (Гостевая система).
  const guests = offsite ? null : guestGroups(order.items);
  // The client ordered and paid an Atlas order in Atlas: its dishes are not cancelled one by one here.
  const fixedComposition = isAtlasOrder(order);
  // A delivery-app order is paid there (online or to the courier): the till takes no payment for it.
  const payable = canAcceptPayment && !externalPaymentLabel(order);
  // Перенос на другой стол — только для неоплаченного заказа в зале.
  const canMove = billCorrection && !offsite && !unclaimedQr;
  const canCancelItem = (item: OrderItem) => canOwnerOperation('cancelItems')
    && (owner || waiterItemPermission(order, item, 'cancel', policies).allowed);
  // Меню блюда открывается без проверки права на отмену: запрет касается только «Отменить».
  const itemActionable = (item: OrderItem) => (billCorrection || closed) && !unclaimedQr
    && item.status !== 'rejected' && item.status !== 'cancelled';
  const actionableItems = order.items.filter(itemActionable);
  const pendingRequest = (itemId: string) => {
    const request = pendingCancellations.data?.find((row) => row.itemId === itemId);
    return request ? request.kind === 'status' ? 'status' as const : 'cancel' as const : undefined;
  };
  const cancellationPending = (itemId: string) => pendingRequest(itemId) === 'cancel';
  const menuItem = order.items.find((item) => item.id === menuItemId);
  const pick = (ids: string[]) => actionableItems.filter((item) => ids.includes(item.id));
  // The radial menu acts on the picked dishes, or on the one tapped.
  const menuTargets = selection ? pick(selection) : menuItem && itemActionable(menuItem) ? [menuItem] : [];
  const menuOpen = menuTargets.length > 0 && !administratorTarget;
  const pickedCount = selection ? menuTargets.length : 0;
  const closeMenu = () => { setMenuItemId(null); setSelection(null); };
  const fitKey = `${order.id}:${order.items.length}:${guests?.length ?? 0}:${selection === null}`;
  // Each layout pass measures the dishes at the current density and moves it toward the size that just fits.
  const fitDishes = () => {
    const state = fit.current;
    if (state.key !== fitKey) { state.key = fitKey; state.passes = 0; state.last = null; }
    const { room, height, density: current } = state;
    if (!room || !height || state.passes >= FIT_PASSES) return;
    const guess = order.items.length * DISH_SHRINK + (guests?.length ?? 0) * GUEST_SHRINK
      + Math.max(0, order.items.length + (guests?.length ?? 0) - 1) * GAP_SHRINK;
    const measured = state.last && state.last.density !== current ? (state.last.height - height) / (current - state.last.density) : 0;
    const slope = measured > 1 ? measured : Math.max(1, guess);
    state.last = { density: current, height };
    const loose = height + current * slope;
    // Rounded up to a twentieth, so the last dish is not cut by a pixel.
    const target = loose <= room ? 0 : Math.min(1, Math.ceil(((loose - room) / slope) * 20) / 20);
    if (target === current) return;
    state.passes += 1;
    state.resizing = true;
    state.density = target;
    setDensity(target);
  };
  const toggleItem = (id: string) => {
    setMenuItemId(null);
    setSelection((current) => !current ? [id] : current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };
  const pickAll = (items: OrderItem[], on: boolean) => {
    const ids = items.filter(itemActionable).map((item) => item.id);
    setMenuItemId(null);
    setSelection((current) => on ? [...new Set([...(current ?? []), ...ids])] : (current ?? []).filter((id) => !ids.includes(id)));
  };
  const cancelItems = closed ? [] : pick(cancelIds);
  const statusItems = pick(statusIds);
  const packItems = pick(packIds);
  const canPrintPreliminary = (canPrint || canRequestPrint) && canRequestPreliminaryBill(order) && !unclaimedQr;
  // An Atlas order keeps the composition the client ordered and paid in Atlas: nothing is added to it here.
  const showEdit = waiterOrderPermission(order, 'edit', policies).allowed && !unclaimedQr && !fixedComposition;
  const showActions = !unclaimedQr && (showEdit || actionableItems.length > 0);
  const splitModes: SplitMode[] = [];
  if (payable) {
    if (canSplitOrder(order)) splitModes.push('items');
    if (canSplitAmount(order)) splitModes.push('amount', 'equal');
  }
  const showSplit = splitModes.length > 0;
  const preliminaryPending = print.isPending || printingDirect;
  const printDirectly = (preliminary: boolean) => {
    setPrintingDirect(true);
    void printReceipt(order.id, { preliminary }).catch(onError).finally(() => setPrintingDirect(false));
  };

  const runProtectedAction = (action: () => void) => {
    setActionCooldown(5);
    action();
  };

  const requestPreliminaryReceipt = () => {
    if (!canPrintPreliminary || preliminaryPending) return;
    if (canPrint) {
      printDirectly(true);
      return;
    }
    Promise.all([
      print.mutateAsync({ orderId: order.id, type: 'preliminary' }),
      fetchReceipt(order.id),
    ])
      .then(([request, receipt]) => beginPrint(request, receipt))
      .catch(onError);
  };

  const openAdministratorPrompt = (items?: OrderItem[]) => {
    setCancelIds([]);
    requestCancellation.reset();
    setAdministratorTarget({ items: items?.length ? items : undefined });
  };

  const itemsLabel = (items: OrderItem[]) => items.length === 1 ? orderItemName(items[0]) : `${t('Блюд')}: ${items.length}`;

  const reason = cancelReason === 'Другое' ? cancelOther.trim() || 'Другое' : cancelReason;
  // PWA cancelItemsFromOrder: блюда отменяются по одному; без права — оставшиеся уходят заявкой администратору.
  const cancelItemsFromOrder = async (items: OrderItem[]) => {
    const done: OrderItem[] = [];
    for (const item of items) {
      try {
        await cancelReadyItem.mutateAsync({ orderId: order.id, itemId: item.id, reason });
        done.push(item);
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 403) openAdministratorPrompt(items.slice(done.length));
        else onError(error);
        break;
      }
    }
    if (!done.length) return;
    const message = done.length === 1 ? `${orderItemName(done[0])} ${t('отменено')}` : `${t('Отменено блюд')}: ${done.length}`;
    push({ message, type: 'danger', at: new Date().toISOString() });
  };

  const confirmCancelItems = () => {
    if (!cancelItems.length) return;
    const items = cancelItems;
    setCancelIds([]);
    if (items.every(canCancelItem)) void cancelItemsFromOrder(items);
    else openAdministratorPrompt(items);
  };

  const updateItemsServiceFromOrder = async (items: OrderItem[], patch: ItemServicePatch) => {
    try {
      await updateItemsService.mutateAsync({ orderId: order.id, itemIds: items.map((item) => item.id), ...patch });
      const message = patch.packed !== undefined
        ? `${itemsLabel(items)}: ${t(patch.packed ? 'упаковано' : 'упаковка снята')}`
        : `${itemsLabel(items)}: ${t(patch.takeaway ? 'с собой' : 'в заведении')}`;
      push({ message, type: 'success', at: new Date().toISOString() });
    } catch (error) {
      onError(error);
    }
  };

  const requestItemStatusFromOrder = async (items: OrderItem[], takeaway: boolean) => {
    try {
      await requestItemStatus.mutateAsync({ orderId: order.id, itemIds: items.map((item) => item.id), takeaway });
      push({ message: `${itemsLabel(items)}: ${t('заявка на смену статуса отправлена')}`, type: 'success', at: new Date().toISOString() });
    } catch (error) {
      onError(error);
    }
  };

  function runItemsAction(action: ItemsAction | RadialAction, items: OrderItem[]) {
    if (!items.length) return;
    if (action === 'status') { setStatusIds(items.map((item) => item.id)); return; }
    if (action === 'move') { if (canMove) setMoveIds(items.map((item) => item.id)); return; }
    // Упакованное блюдо повторно не упаковывается.
    if (action === 'pack') { setPackIds(items.filter((item) => !item.packed).map((item) => item.id)); return; }
    if (action === 'refund') {
      setRefundItemId(items.length === actionableItems.length && items.length > 1 ? '' : items[0].id);
      return;
    }
    if (closed || fixedComposition || items.some((item) => cancellationPending(item.id))) return;
    if (items.some((item) => !canCancelItem(item))) { openAdministratorPrompt(items); return; }
    setCancelIds(items.map((item) => item.id));
    setCancelReason(DEFAULT_ITEM_CANCEL_REASON);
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

  // PWA finishMoveItems: весь заказ ушёл со стола — открываем стол, на котором он теперь.
  const finishMoveItems = ({ sourceOrder, targetOrder }: MoveResult) => {
    setMoveIds(null);
    const label = targetOrder.table.name ? `«${targetOrder.table.name}»` : `№${targetOrder.table.number}`;
    const whole = sourceOrder.id === targetOrder.id || sourceOrder.status === 'cancelled';
    if (whole) {
      selectTable(orderCartDestination(targetOrder), targetOrder.id);
      if (!pos) navigation.replace('OrderDetail', { orderId: targetOrder.id });
    }
    push({ message: `${t(whole ? 'Заказ перенесён на стол' : 'Блюда перенесены на стол')} ${label}`, type: 'success', at: new Date().toISOString() });
  };

  const callAdministrator = () => administratorCall.mutate(order.id, {
    onSuccess: () => {
      setAdministratorTarget(null);
      push({ message: 'Администратор вызван', type: 'success', at: new Date().toISOString() });
    },
    onError,
  });

  const requestItemCancellation = async (itemReason: string) => {
    const items = administratorTarget?.items;
    if (!items || requestCancellation.isPending) return;
    try {
      for (const item of items) await requestCancellation.mutateAsync({ orderId: order.id, itemId: item.id, reason: itemReason });
      setAdministratorTarget(null);
      push({ message: 'Заявка на отмену отправлена', type: 'success', at: new Date().toISOString() });
    } catch {
      // Ошибка видна в окне (requestError).
    }
  };

  const administratorSheet = (
    <InsufficientPermissionsSheet
      visible={!!administratorTarget}
      pending={administratorCall.isPending || requestCancellation.isPending}
      itemName={administratorTarget?.items ? administratorTarget.items.map(orderItemName).join(', ') : undefined}
      onRequestCancellation={administratorTarget?.items ? (value) => void requestItemCancellation(value) : undefined}
      requestError={requestCancellation.error ? apiError(requestCancellation.error) : undefined}
      onClose={() => setAdministratorTarget(null)}
      onCall={callAdministrator}
    />
  );

  // PWA cancelAfterPartialRejection: без права отмены — сразу «Позвать администратора».
  const cancelWholeOrder = () => {
    if (!canOwnerOperation('cancelOrders') || (!owner && !waiterOrderPermission(order, 'cancel', policies).allowed)) {
      openAdministratorPrompt();
      return;
    }
    const draft = useCart.getState();
    cancelOrder.mutate(
      { orderId: order.id, reason: 'Клиент отменил заказ после частичного отказа кухни' },
      {
        onSuccess: () => {
          const current = useCart.getState();
          if (current.tableId === orderCartDestination(order).id && current.lines === draft.lines && (current.activeOrderId === order.id || current.editingOrderId === order.id)) current.clear();
          push({ message: 'Заказ отменён', type: 'danger', at: new Date().toISOString() });
          if (pos) pos.onClose();
          else navigation.getParent()?.navigate('Tables');
        },
        onError: (error) => {
          if (isAxiosError(error) && error.response?.status === 403) openAdministratorPrompt();
          else onError(error);
        },
      },
    );
  };

  const waitingDecision = order.status === 'partially_rejected' && order.requiresWaiterDecision;
  const decision = waitingDecision ? (
      <PartialRejectionScreen
        order={order}
        busy={resolve.isPending || removeRejected.isPending || cancelOrder.isPending}
        onReplacePress={(item) => {
          const destination = orderCartDestination(order);
          selectTable(destination, order.id);
          setReplacementTarget({
            orderId: order.id,
            table: destination,
            item,
          });
          push({ message: `Выберите блюдо на замену: ${orderItemName(item)}`, type: 'info', at: new Date().toISOString() });
          navigateToMenu();
        }}
        onRemove={(item) =>
          removeRejected.mutate(
            { orderId: order.id, itemId: item.id },
            {
              onSuccess: () => push({ message: `${orderItemName(item)} убрано из заказа`, type: 'success', at: new Date().toISOString() }),
              onError,
            },
          )
        }
        onContinue={() =>
          resolve.mutate(order.id, {
            onSuccess: () => push({ message: 'Заказ продолжен без отказанного блюда', type: 'success', at: new Date().toISOString() }),
            onError,
          })
        }
        onCancel={cancelWholeOrder}
        administratorSheet={pos ? null : administratorSheet}
      />
    ) : null;
  if (decision && !pos) return decision;

  const billButton = (compact: boolean) => (
    <FastPressable
      accessibilityRole="button"
      accessibilityLabel="Счёт"
      disabled={preliminaryPending}
      onPress={requestPreliminaryReceipt}
      style={[styles.preReceiptBtn, compact ? styles.preReceiptCompact : styles.preReceiptWide, preliminaryPending && styles.preReceiptBtnDisabled]}
    >
      {preliminaryPending ? <ActivityIndicator color={colors.primary} /> : <>
        {!compact && <PwaIcon name="adminPrinter" size={20} color={colors.primary} />}
        <Text style={styles.preReceiptText} translate>Счёт</Text>
      </>}
    </FastPressable>
  );
  // PWA ActionButton `leading`: «Счёт» слева от основного действия (или над ним).
  const leading = canPrintPreliminary && !showSplit && !pos ? billButton : undefined;
  const inRow = (node: React.ReactNode) => leading
    ? <View style={styles.actions}>{leading(true)}<View style={{ flex: 1, minWidth: 0 }}>{node}</View></View>
    : node;
  const alone = leading ? leading(false) : null;
  // PWA ActionButton `tile`: on the cash desk the next step is one wide tile and a state is a plain one.
  const Step = pos ? StepTile : Button;
  const inState = (text: string, node: React.ReactNode) => pos ? <StateTile>{text}</StateTile> : inRow(node);

  const mainAction = (): React.ReactNode => {
    if (unclaimedQr) {
      return inRow(
        <Step fontWeight="600"
          title="Взять заказ"
          loading={claimQr.isPending}
          disabled={busy}
          onPress={() =>
            claimQr.mutate(order.id, {
              onSuccess: (updated) => {
                selectTable(
                  { id: updated.table.id, number: updated.table.number, name: updated.table.name, hallName: updated.table.hall?.name },
                  updated.id,
                );
                push({ message: `${t('QR-заказ взят')} · ${tableLabel(updated.table, t('Стол'))}`, type: 'success', at: new Date().toISOString() });
              },
              onError,
            })
          }
        />,
      );
    }
    // Заказ Atlas: курьер сам отмечает в Atlas, что забрал и доставил заказ, оплату доставки ведёт Atlas. Кассир
    // только выдаёт клиенту заказ самовывоза — отметка уходит в Atlas; самовывоз наличными затем оплачивают здесь.
    if (isAtlasOrder(order) && order.source === 'pickup' && order.status === 'ready') {
      return inRow(
        <Step fontWeight="600"
          title={cooldownActive ? String(actionCooldown) : 'Выдан клиенту'}
          loading={busy && !cooldownActive}
          disabled={cooldownActive}
          onPress={() => runProtectedAction(() => atlasComplete.mutate(order.id, { onError }))}
        />,
      );
    }
    // Курьер Atlas забирает заказ только по коду выдачи, который называет кассиру. На кассе это плитка внизу.
    if (!pos && awaitsAtlasCourier(order)) {
      return inRow(<Button fontWeight="600" title="Выдать по коду" disabled={busy} onPress={handover.show} />);
    }
    if (isAtlasOrder(order) && order.source === 'delivery' && ['ready', 'picked_up', 'served', 'waiting_payment'].includes(order.status)) {
      // С оплатой курьеру курьер выкупает заказ: забирая его, отдаёт кассиру наличные.
      if (canAcceptPayment && courierMayPay(order) && !pos) {
        return inRow(
          <Button fontWeight="600" style={styles.courierPaidBtn}
            title={cooldownActive ? String(actionCooldown) : `${t('Курьер оплатил')} ${money(order.finalAmount)}`}
            loading={busy && !cooldownActive}
            disabled={cooldownActive}
            onPress={() => runProtectedAction(() => atlasCourierPaid.mutate(order.id, { onError }))}
          />,
        );
      }
      const courier = order.externalPayment === 'courier';
      const text = order.status === 'ready' ? 'Ждёт курьера Atlas' : order.status === 'picked_up' ? 'Курьер Atlas везёт заказ'
        : courier ? 'Ждёт оплаты от курьера' : 'Закроется, когда курьер отметит доставку';
      return inState(text,
        <View style={styles.statusInfoBox}>
          <PwaIcon name="info" size={16} color={colors.primary} strokeWidth={2} />
          <Text style={styles.statusInfoText} translate>{text}</Text>
        </View>,
      );
    }
    if (
      !isOffsite(order.source) && hasReadyStationItem &&
      !['paid', 'cancelled', 'rejected', 'waiting_payment', 'picked_up', 'served', 'ready'].includes(order.status)
    ) {
      return inRow(
        <Step fontWeight="600"
          title={cooldownActive ? String(actionCooldown) : 'Забрал с кухни'}
          loading={busy && !cooldownActive}
          disabled={cooldownActive}
          onPress={() => runProtectedAction(() => pickedUp.mutate(order.id, { onError }))}
        />,
      );
    }
    switch (order.status) {
      case 'ready': {
        const needsCourier = order.source === 'delivery' && Boolean(order.externalOrderId || order.deliveryAddress);
        return inRow(
          <Step fontWeight="600"
            title={cooldownActive ? String(actionCooldown) : needsCourier ? 'Передать курьеру'
              : isOffsite(order.source) ? 'Выдать заказ' : 'Вынес гостям'}
            loading={busy && !cooldownActive}
            disabled={cooldownActive}
            onPress={() => runProtectedAction(() => (needsCourier ? pickedUp : isAtlasOrder(order) ? atlasComplete : served).mutate(order.id, { onError }))}
          />,
        );
      }
      case 'picked_up':
        return inRow(
          <Step fontWeight="600"
            title={cooldownActive ? String(actionCooldown) : order.source === 'delivery' ? 'Отметить доставленным' : 'Вынес гостям'}
            loading={busy && !cooldownActive}
            disabled={cooldownActive}
            onPress={() => runProtectedAction(() => (isAtlasOrder(order) ? atlasComplete : served).mutate(order.id, { onError }))}
          />,
        );
      case 'served':
        // The cash desk takes the payment with its own «Оплата» tile.
        if (pos) return <StateTile>{allActiveItemsServed ? ORDER_STATUS[order.status].label : 'Есть неподанные блюда'}</StateTile>;
        if (!payable) return alone;
        return (
          <View style={{ gap: spacing.sm }}>
            {!allActiveItemsServed ? (
              <View style={styles.servedWarning}>
                <Text style={styles.servedWarningText} translate>Нельзя перейти к оплате: есть неподанные блюда.</Text>
              </View>
            ) : null}
            {inRow(<Button fontWeight="600"
              title={cooldownActive ? String(actionCooldown) : 'Перейти к оплате'}
              loading={busy && !cooldownActive}
              disabled={cooldownActive || !allActiveItemsServed}
              onPress={() => runProtectedAction(() => goToPayment(order))}
            />)}
          </View>
        );
      case 'waiting_payment':
        if (payable && !pos) return inRow(<Button title="Перейти к оплате" fontWeight="600" disabled={busy} onPress={() => goToPayment(order)} />);
        return inState('Ожидает оплаты',
          <View style={styles.waitingPaymentBox}>
            <Text style={styles.waitingPaymentText} translate>Ожидает оплаты</Text>
          </View>,
        );
      case 'sent_to_kitchen':
      case 'accepted_by_kitchen':
      case 'cooking':
      case 'partially_rejected':
        return inState(`${t(ORDER_STATUS[order.status].label)} - ${t('ожидаем кухню')}`,
          <View style={styles.statusInfoBox}>
            <PwaIcon name="info" size={16} color={colors.primary} strokeWidth={2} />
            <Text style={styles.statusInfoText} translate>{ORDER_STATUS[order.status].label} - ожидаем кухню</Text>
          </View>,
        );
      case 'rejected':
        return inState('Кухня отказала в заказе',
          <View style={styles.rejectedInfoBox}>
            <Text style={styles.rejectedInfoText} translate>Кухня отказала в заказе</Text>
          </View>,
        );
      default:
        return pos ? <StateTile>{ORDER_STATUS[order.status].label}</StateTile> : alone;
    }
  };

  /** Открыть редактирование заказа (переиспользует логику корзины/сетов). */
  const startEditOrder = async () => {
    if (await startOrderEdit(order)) navigateToMenu();
  };

  return (
    <SafeAreaView style={pos ? styles.till : [styles.safe, wideDetail && styles.safeWide]} edges={[]}>
      {paymentSheet}
      {handover.node}
      {pos ? moveIds && canMove ? <PosMoveItems order={order} initialItemIds={moveIds} halls={halls.data ?? []} orders={orders.data ?? []}
        onClose={() => setMoveIds(null)} onMoved={finishMoveItems} /> : pos.render({
        order, checks: family, openCheck: openFamilyCheck, busy, closed, offsite, unclaimedQr, fixedComposition, canPack, canMove,
        actionable: actionableItems, pending: pendingRequest, runItems: runItemsAction,
        setTakeaway: (items, takeaway) => void updateItemsServiceFromOrder(items, { takeaway }),
        edit: () => void startEditOrder(),
        splitModes, split: (mode) => mode === 'items' ? openSplitItems(order) : goToPayment(order, mode),
        pay: () => goToPayment(order),
        courierPaid: canAcceptPayment && courierMayPay(order) && !atlasCourierPaid.isPending
          ? () => atlasCourierPaid.mutate(order.id, { onError }) : undefined,
        step: mainAction(), decision,
      }) : <>
      <View style={styles.titleBlock}>
        {order.orderSourceNameSnapshot ? <Text style={styles.orderSource}>
          {t('Источник заказа')} · {order.orderSourceNameSnapshot}
        </Text> : null}
        <View style={styles.titleMainRow}>
          <Text style={styles.title} numberOfLines={1} translate>
            Заказ {displayOrderNumber(order.orderNumber)}{' '}
            <Text style={styles.titleMuted}>
              {orderLocation(order, t)}
            </Text>
          </Text>
          {!showActions ? <View style={styles.inlineBadges}>
            <OrderStatusBadges order={order} size="sm" />
          </View> : null}
          {unclaimedQr || showActions ? <View style={styles.titleActions}>
            {unclaimedQr ? (
              <View style={styles.qrBadge}>
                <Text style={styles.qrBadgeText}>QR</Text>
              </View>
            ) : null}
            {showActions ? (
              <FastPressable
                accessibilityRole="button"
                accessibilityHint={t('Отметьте блюда и выберите действие.')}
                onPress={() => setActionsOpen(true)}
                style={styles.editOrderBtn}
              >
                <PwaIcon name="pencil" size={16} color={colors.textSecondary} strokeWidth={2} />
                <Text style={styles.editOrderText} translate>Изменить</Text>
              </FastPressable>
            ) : null}
          </View> : null}
        </View>
        {showActions ? <View style={styles.statusRow}>
          <OrderStatusBadges order={order} size="sm" align="start" />
        </View> : null}
        {family.length > 1 ? <Select title="Чеки стола" value={order.id} disabled={busy} style={styles.checkSelect}
          options={family.map((check) => ({ value: check.id, label: `${t('Чек')} ${displayOrderNumber(check.orderNumber)}`, translate: false }))}
          onChange={(id) => {
            const check = family.find((candidate) => candidate.id === id && candidate.id !== order.id);
            if (check) openFamilyCheck(check);
          }} /> : null}
      </View>

      {/* Позиции — компактный список; радиальное меню блюда лежит поверх, вне прокрутки. */}
      <View style={styles.listArea}>
      {/* PWA: while dishes are picked, «Выделить все» and the way out sit above the list. */}
      {selection ? (() => {
        const all = pickedCount > 0 && pickedCount === actionableItems.length;
        return <View style={styles.pickBar}>
          <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked: all ? true : pickedCount ? 'mixed' : false }}
            onPress={() => pickAll(actionableItems, !all)} style={styles.pickAll} hitSlop={6}>
            <PickBox state={all ? true : pickedCount ? 'mixed' : false} />
            <Text style={styles.pickAllText} translate>Выделить все</Text>
          </FastPressable>
          <Text style={styles.pickCount}>{t('Выбрано')}: {pickedCount}</Text>
          <FastPressable accessibilityRole="button" accessibilityLabel={t('Снять выделение')} onPress={closeMenu} style={styles.pickClose} hitSlop={6}>
            <PwaIcon name="close" size={16} color={colors.textSecondary} strokeWidth={2.2} />
          </FastPressable>
        </View>;
      })() : null}
      <SheetScrollView ref={listRef} contentContainerStyle={[styles.list, { gap: shrink(spacing.sm, GAP_SHRINK, density) }, menuOpen && styles.listMenuRoom]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onLayout={(event) => {
          listViewport.current.height = event.nativeEvent.layout.height;
          fit.current.room = event.nativeEvent.layout.height - 2 * spacing.sm;
          fitDishes();
        }}
        onContentSizeChange={(_width, height) => {
          const state = fit.current;
          // A change of its own (a status line, a refund) starts the fitting over; one from a new size goes on with it.
          if (!state.resizing) { state.passes = 0; state.last = null; }
          state.resizing = false;
          // The menu's room at the bottom is not the dishes' height.
          state.height = height - spacing.sm - (menuOpen ? MENU_ROOM : spacing.sm);
          fitDishes();
        }}
        onScroll={(event) => { listViewport.current.offset = event.nativeEvent.contentOffset.y; }}>
        {isOffsite(order.source) ? (
          <View style={styles.deliveryBox}>
            <Text style={styles.deliveryAddress}>{order.deliveryAddress || order.pickupTime}</Text>
            {order.deliveryCustomerName || order.deliveryCustomerPhone ? <View style={styles.deliveryContacts}>
              {order.deliveryCustomerName ? <Text style={styles.deliveryContact}>{order.deliveryCustomerName}</Text> : null}
              {order.deliveryCustomerPhone ? <Text accessibilityRole="link" style={styles.deliveryPhone}
                onPress={() => void Linking.openURL(`tel:${order.deliveryCustomerPhone}`)}>{order.deliveryCustomerPhone}</Text> : null}
            </View> : null}
          </View>
        ) : null}
        {order.comment ? <Text style={styles.orderComment}>{order.comment}</Text> : null}
        {(guests ? guests.flatMap((group) => group.items) : order.items).map((it) => {
          const picked = !!selection?.includes(it.id) && itemActionable(it);
          const selected = selection ? picked : menuOpen && menuItemId === it.id;
          const guestHead = guests?.find((group) => group.items[0] === it);
          return (
            <React.Fragment key={it.id}>
            {/* Headers are siblings of the cards, so each card's layout stays relative to the list for the radial menu. */}
            {guestHead ? (() => {
              const own = guestHead.items.filter(itemActionable);
              const count = own.filter((item) => selection?.includes(item.id)).length;
              const state = own.length > 0 && count === own.length ? true : count ? 'mixed' as const : false;
              const head = <>
                <View style={styles.guestHeadName}>
                  {selection && own.length > 0 ? <PickBox state={state} /> : null}
                  <Text style={styles.guestHeadText}>{t('Гость')} {guestHead.number}</Text>
                </View>
                <Text style={styles.guestHeadText}>{money(guestHead.sum)}</Text>
              </>;
              const style = [styles.guestHead, { paddingVertical: shrink(6, 3, density) },
                guestHead !== guests![0] && { marginTop: shrink(spacing.sm, 4, density) }];
              // While dishes are picked, the guest's bar picks all of the guest's dishes.
              return selection && own.length > 0
                ? <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked: state }} style={style}
                  onPress={() => pickAll(own, state !== true)}>{head}</FastPressable>
                : <View style={style}>{head}</View>;
            })() : null}
            <ItemCard
              key={it.id}
              item={it}
              clickable={itemActionable(it)}
              requested={pendingRequest(it.id)}
              offsite={offsite}
              selected={selected}
              picking={!!selection}
              density={density}
              disabled={busy}
              onLayout={(layout) => { itemLayouts.current[it.id] = layout; }}
              onPress={() => selection ? toggleItem(it.id) : setMenuItemId(selected ? null : it.id)}
              onLongPress={() => {
                Vibration?.vibrate?.(12);
                toggleItem(it.id);
              }}
            />
            </React.Fragment>
          );
        })}
        <TerminalOrderRefunds order={order} />
      </SheetScrollView>
      <RadialMenu open={menuOpen} overhang={40} onClose={closeMenu} onAction={runMenuAction}
        disabled={{ cancel: closed || fixedComposition || menuTargets.some((item) => cancellationPending(item.id)),
          pack: menuTargets.length > 0 && menuTargets.every((item) => item.packed), move: !canMove }} hidden={{ pack: !canPack, status: offsite }} />
      </View>

      <View style={styles.footer}>
        {Number(order.deliveryFee) > 0 && <View style={styles.totalRow}>
          <Text style={styles.feeLabel} translate>Доставка</Text><Text style={styles.feeLabel}>{money(order.deliveryFee ?? 0)}</Text>
        </View>}
        {order.packagingCharges?.map((line, index) => <View key={`${line.ingredientId ?? line.name}-${index}`} style={styles.totalRow}>
          <Text style={[styles.feeLabel, styles.feeName]} numberOfLines={1}>{t('Упаковка')}: {line.name} × {Number(line.quantity)}</Text>
          <Text style={styles.feeLabel}>{money(line.amount)}</Text>
        </View>)}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel} translate>Итого</Text>
          <NumberTicker value={Number(order.finalAmount)} style={styles.totalValue} digitHeight={26} />
        </View>
        {Number(order.refundedAmount ?? 0) > 0 ? (
          <>
            <View style={styles.totalRow}>
              <Text style={styles.feeLabel} translate>Возвращено</Text>
              <Text style={styles.feeLabel}>{money(order.refundedAmount ?? 0)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.feeLabel} translate>Оплата после возврата</Text>
              <Text style={styles.feeLabel}>{money(Number(order.finalAmount) - Number(order.refundedAmount))}</Text>
            </View>
          </>
        ) : null}
        {order.status === 'paid' && (canPrint || canRequestPrint) && <Button title="Повторить печать чека" variant="secondary"
          loading={preliminaryPending} onPress={() => {
            if (canPrint) printDirectly(false);
            else print.mutate({ orderId: order.id, type: 'receipt' }, { onError });
          }} />}

        <View style={styles.footerActions}>
          {closed && !unclaimedQr ? (
            <View style={styles.closedInfoBox}>
              <PwaIcon name="info" size={16} color={colors.textSecondary} strokeWidth={2} />
              <Text style={styles.closedInfoText} translate>Заказ оплачен. Через «Изменить» можно упаковать блюда, отправить заявку на смену статуса или возврат.</Text>
            </View>
          ) : null}
          {unclaimedQr ? (
            <View style={styles.qrInfoBox}>
              <Text style={styles.qrInfoText} translate>Этот QR-заказ видят все официанты. Нажмите «Взять заказ», чтобы закрепить его за собой.</Text>
            </View>
          ) : null}
          {showSplit ? (
            <View style={styles.actions}>
              {canPrintPreliminary ? billButton(false) : null}
              <SplitBillMenu availableModes={splitModes} disabled={busy || preliminaryPending}
                buttonStyle={[styles.preReceiptBtn, styles.preReceiptWide]}
                trigger={() => <>
                  <PwaIcon name="split" size={18} color={colors.primary} />
                  <Text style={styles.preReceiptText} numberOfLines={1} translate>Разделить счёт</Text>
                </>}
                onSelect={(mode) => mode === 'items' ? openSplitItems(order) : goToPayment(order, mode)} />
            </View>
          ) : null}
          {mainAction()}
        </View>
      </View>
      </>}

      {/* A key of its own: on the till the order screen beside it is keyed by the same order. */}
      {splitOrder && <SplitOrderSheet key={`split-${splitOrder.id}`} order={splitOrder} onClose={() => setSplitOrder(null)}
        onSplit={(source, next) => {
          setSplitOrder(null);
          selectTable(orderCartDestination(source), source.id);
          setPaymentOrder(source);
          push({ message: `${t('Создан чек')} ${displayOrderNumber(next.orderNumber)}`, type: 'success', at: new Date().toISOString() });
        }} />}

      <CancelReadyItemSheet
        items={administratorTarget ? [] : cancelItems}
        canChooseReason={cancelItems.length > 0 && cancelItems.every(canCancelItem)}
        reason={cancelReason}
        other={cancelOther}
        submitting={cancelReadyItem.isPending}
        onReasonChange={setCancelReason}
        onOtherChange={setCancelOther}
        onClose={() => {
          setCancelIds([]);
          setCancelReason(DEFAULT_ITEM_CANCEL_REASON);
          setCancelOther('');
        }}
        onConfirm={confirmCancelItems}
      />
      <PackagingSheet orderId={order.id} items={packItems} submitting={updateItemsService.isPending}
        onClose={() => setPackIds([])}
        onSubmit={(items, patch) => { setPackIds([]); void updateItemsServiceFromOrder(items, patch); }} />
      <ItemStatusSheet items={statusItems} closed={closed} offsite={offsite}
        submitting={updateItemsService.isPending || requestItemStatus.isPending}
        onClose={() => setStatusIds([])}
        onChoose={(changed, takeaway) => {
          setStatusIds([]);
          if (!changed.length) return;
          if (closed) void requestItemStatusFromOrder(changed, takeaway);
          else void updateItemsServiceFromOrder(changed, { takeaway });
        }} />
      <ItemActionsSheet open={actionsOpen} items={actionableItems} closed={closed} pending={pendingRequest} canPack={canPack}
        canMove={canMove} canCancel={!fixedComposition} canChangeStatus={!offsite}
        onEditComposition={showEdit && !closed ? startEditOrder : undefined}
        onClose={() => setActionsOpen(false)}
        onAction={(action, items) => { setActionsOpen(false); runItemsAction(action, items); }} />
      {moveIds && canMove && !pos ? <MoveItemsSheet order={order} initialItemIds={moveIds} halls={halls.data ?? []}
        onClose={() => setMoveIds(null)} onMoved={finishMoveItems} /> : null}
      {refundItemId !== null && closed ? <OrderRefundForm order={order} mode="request" initialItemId={refundItemId || undefined}
        onClose={() => setRefundItemId(null)} /> : null}
      {administratorSheet}
    </SafeAreaView>
  );
}

function orderItemName(item: OrderItem) {
  return item.dishVariantNameSnapshot
    ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
    : item.dishNameSnapshot;
}

export function safeComment(value: string | null | undefined): string | null {
  if (!value) return null;
  if ([...value].every((char) => char === '�' || char === ' ')) return null;
  return value;
}

export function setComponentLabel(component: OrderSetComponent) {
  const original = component.originalVariantNameSnapshot
    ? `${component.originalNameSnapshot} ${component.originalVariantNameSnapshot}`
    : component.originalNameSnapshot;
  if (component.action !== 'replaced') return { original, final: null };
  const final = component.finalVariantNameSnapshot
    ? `${component.finalNameSnapshot ?? ''} ${component.finalVariantNameSnapshot}`
    : component.finalNameSnapshot;
  return { original, final };
}

export function itemStatusText(status: OrderItemStatus) {
  if (status === 'ready' || status === 'served') return 'Готово';
  if (status === 'cooking' || status === 'accepted') return 'Готовится';
  if (status === 'rejected') return 'Отказано';
  if (status === 'cancelled') return 'Отменено';
  return 'Ожидает';
}

/** Poster's square checkbox: blue with a tick, or a dash when only some of a group are picked (PWA PickBox). */
function PickBox({ state }: { state: boolean | 'mixed' }) {
  return (
    <View style={[styles.pickBox, state ? styles.pickBoxOn : null]}>
      {state ? <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
        <Path d={state === 'mixed' ? 'M5 12h14' : 'm5 12.5 4.5 4.5L19 7.5'} stroke={colors.white} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
      </Svg> : null}
    </View>
  );
}

function ItemCard({
  item,
  clickable,
  requested,
  offsite,
  selected,
  picking = false,
  density = 0,
  disabled,
  onLayout,
  onPress,
  onLongPress,
}: {
  item: OrderItem;
  clickable: boolean;
  requested: 'cancel' | 'status' | undefined;
  offsite: boolean;
  selected: boolean;
  /** Dishes are being picked: a checkbox before the name. */
  picking?: boolean;
  /** 0 — as drawn, 1 — the smallest finger-sized row (a long order). */
  density?: number;
  disabled: boolean;
  onLayout: (layout: { y: number; height: number }) => void;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const name = orderItemName(item);
  const done = item.status === 'ready' || item.status === 'served';
  const rejected = item.status === 'rejected' || item.status === 'cancelled';
  const cooking = item.status === 'accepted' || item.status === 'cooking';
  const comment = safeComment(item.comment);
  const setParts = item.setComponents ?? [];
  const note = { fontSize: shrink(13, 0.5, density) };
  const hasExtra = setParts.length > 0 || comment || (rejected && item.rejectReason) ||
    !!item.modifierSelections?.length || !!item.excludedIngredientNames?.length;
  return (
    <FastPressable disabled={!clickable || disabled} onPress={onPress} onLongPress={onLongPress} delayLongPress={450}
      accessibilityRole={picking ? 'checkbox' : undefined}
      accessibilityState={picking ? { checked: selected, disabled: !clickable || disabled } : { expanded: selected, disabled: !clickable || disabled }}
      onLayout={(event) => onLayout({ y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height })}
      style={[styles.itemCard, { minHeight: shrink(56, 6, density), paddingVertical: shrink(spacing.md, 3, density) },
        rejected && styles.itemCardRejected, !rejected && selected && styles.itemCardSelected]}>
      <View style={styles.itemMainRow}>
        {picking ? clickable ? <PickBox state={selected} /> : <View style={styles.pickSpacer} /> : null}
        <Text style={[styles.itemName, { fontSize: shrink(fontSize.md, 1, density) }, rejected && styles.itemRejectedName]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.itemQty}>×{item.quantity}</Text>
        <View style={styles.itemRight}>
          <Text style={[styles.itemPrice, { fontSize: shrink(fontSize.md, 1, density) }]}>{money(item.finalPrice)}</Text>
          {done ? (
            <Text style={[styles.itemDone, note]} translate>✓ Готово</Text>
          ) : cooking ? (
            <Text style={[styles.itemCooking, note]} translate>Готовится</Text>
          ) : rejected ? (
            <Text style={[styles.itemRejected, note]} translate>{item.status === 'cancelled' ? 'Отменено' : 'Отказано'}</Text>
          ) : (
            // No status yet: the line is kept, so every dish is as tall as one with a status (PWA).
            <Text style={[styles.itemCooking, note]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{' '}</Text>
          )}
        </View>
      </View>
      {requested && !rejected ? <Text style={styles.cancellationRequested} translate>
        {requested === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена'}
      </Text> : null}
      {!rejected && ((item.takeaway && !offsite) || item.packed) ? <View style={styles.itemBadges}>
        {item.takeaway && !offsite ? <View style={styles.takeawayBadge}><Text style={styles.takeawayBadgeText} translate>С собой</Text></View> : null}
        {item.packed ? <View style={styles.packedBadge}><Text style={styles.packedBadgeText} translate>Упаковано</Text></View> : null}
      </View> : null}
      {hasExtra ? (
        <View style={styles.itemExtra}>
          <ModifierSummary details={item} />
          {setParts.length > 0 ? (
            <View style={styles.setParts}>
              {setParts.map((component) => {
                const removed = component.action === 'removed' || component.status === 'cancelled';
                const componentRejected = component.status === 'rejected';
                const label = setComponentLabel(component);
                return (
                  <View key={component.id} style={styles.setPartRow}>
                    <Text
                      style={[
                        styles.setPartName,
                        (removed || componentRejected) && styles.setPartRejectedName,
                      ]}
                      numberOfLines={1}
                     translate>
                      {label.final ? (
                        <>
                          <Text style={styles.setPartOld} translate>{label.original}</Text>
                          <Text style={styles.setPartArrow}> &gt; </Text>
                          <Text style={styles.setPartNew} translate>{label.final}</Text>
                        </>
                      ) : (
                        label.original
                      )}
                    </Text>
                    {component.quantity > 1 ? (
                      <Text style={styles.setPartQty}>×{component.quantity}</Text>
                    ) : null}
                    <View
                      style={[
                        styles.setPartStatus,
                        (component.status === 'ready' || component.status === 'served') && styles.setPartStatusDone,
                        (component.status === 'rejected' || component.status === 'cancelled') && styles.setPartStatusDanger,
                        (component.status === 'cooking' || component.status === 'accepted') && styles.setPartStatusCooking,
                      ]}
                    >
                      <Text
                        style={[
                          styles.setPartStatusText,
                          (component.status === 'ready' || component.status === 'served') && styles.setPartStatusTextDone,
                          (component.status === 'rejected' || component.status === 'cancelled') && styles.setPartStatusTextDanger,
                          (component.status === 'cooking' || component.status === 'accepted') && styles.setPartStatusTextCooking,
                        ]}
                      >
                        {itemStatusText(component.status)}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}
          {comment ? <Text style={styles.itemComment}>{comment}</Text> : null}
          {rejected && item.rejectReason ? (
            <Text style={styles.itemRejectReason} translate>
              {item.status === 'cancelled' ? 'Причина' : 'Отказ'}: {item.rejectReason}
            </Text>
          ) : null}
        </View>
      ) : null}
    </FastPressable>
  );
}

/** Отмеченные блюда в окнах отмены и смены статуса (PWA SelectedItems). */
function SelectedItems({ items }: { items: OrderItem[] }) {
  return (
    <SheetScrollView style={styles.selectedItems} contentContainerStyle={styles.selectedItemsContent} nestedScrollEnabled>
      {items.map((item) => <View key={item.id} style={styles.selectedItemRow}>
        <Text style={styles.selectedItemName} numberOfLines={1}>{orderItemName(item)}</Text>
        <Text style={styles.selectedItemMeta}>×{item.quantity} · {money(item.finalPrice)}</Text>
      </View>)}
    </SheetScrollView>
  );
}

/** PWA «Поменять статус» / «Заявка на смену статуса»: в заведении или с собой для отмеченных блюд. */
function ItemStatusSheet({ items, closed, offsite, submitting, onClose, onChoose }: {
  items: OrderItem[];
  closed: boolean;
  offsite: boolean;
  submitting: boolean;
  onClose: () => void;
  /** changed — блюда, у которых статус действительно меняется; пусто — выбран текущий. */
  onChoose: (changed: OrderItem[], takeaway: boolean) => void;
}) {
  return (
    <BottomSheet
      visible={items.length > 0}
      // PWA: Modal max-w-sm.
      modal={384}
      panelStyle={{ maxWidth: 384 }}
      onClose={onClose}
      title={closed ? 'Заявка на смену статуса' : 'Поменять статус'}
    >
      {items.length > 0 ? <View style={styles.statusBody}>
        <SelectedItems items={items} />
        <View style={styles.statusChoices}>
          {([[false, 'В заведении'], [true, 'С собой']] as const).map(([takeaway, label]) => {
            const changed = items.filter((item) => !!item.takeaway !== takeaway);
            const current = !changed.length;
            const blocked = offsite && !takeaway;
            return (
              <FastPressable key={label} accessibilityRole="button" accessibilityState={{ selected: current, disabled: submitting || blocked }}
                disabled={submitting || blocked} onPress={() => onChoose(current ? [] : changed, takeaway)}
                style={[styles.statusChoice, current && styles.statusChoiceCurrent, (submitting || blocked) && styles.statusChoiceOff]}>
                <Text style={[styles.statusChoiceText, current && styles.statusChoiceTextCurrent]} translate>{label}</Text>
              </FastPressable>
            );
          })}
        </View>
        {closed ? <Text style={styles.statusNote} translate>Заказ оплачен: администратор подтвердит смену статуса. Сумма чека не изменится.</Text> : null}
        {offsite ? <Text style={styles.statusNote} translate>В заказе навынос все блюда с собой</Text> : null}
      </View> : null}
    </BottomSheet>
  );
}

/** PWA «Действие с блюдом» / «Отменить блюда»: причина отмены (только при праве отмены). */
function CancelReadyItemSheet({
  items,
  canChooseReason,
  reason,
  other,
  submitting,
  onReasonChange,
  onOtherChange,
  onClose,
  onConfirm,
}: {
  items: OrderItem[];
  canChooseReason: boolean;
  reason: string;
  other: string;
  submitting: boolean;
  onReasonChange: (value: string) => void;
  onOtherChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const many = items.length > 1;
  return (
    <BottomSheet
      visible={items.length > 0}
      // PWA OrderPanel: Modal max-w-md — a sheet on the phone, a centred dialog without the handle from 640.
      modal={448}
      onClose={onClose}
      dismissible={!submitting}
      title={many ? 'Отменить блюда' : 'Действие с блюдом'}
      panelStyle={{ maxWidth: 448 }}
      footer={
        <View style={styles.cancelReadyFooter}>
          <Button title={many ? 'Отменить блюда' : 'Отменить блюдо'} variant="danger" fontWeight="600" disabled={!items.length} loading={submitting} onPress={onConfirm} />
        </View>
      }
    >
      {items.length > 0 ? <View style={styles.cancelReadyDish}><SelectedItems items={items} /></View> : null}
      {canChooseReason ? <>
      <Text style={styles.cancelReadyLabel} translate>Причина отмены</Text>
      <View style={styles.cancelReasonList}>
        {ITEM_CANCEL_REASONS.map((itemReason) => {
          const active = reason === itemReason;
          return (
            <FastPressable
              key={itemReason}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => onReasonChange(itemReason)}
              style={[styles.cancelReasonRow, active && styles.cancelReasonRowActive]}
            >
              <View style={[styles.cancelRadio, active && styles.cancelRadioActive]}>
                {active ? <View style={styles.cancelRadioDot} /> : null}
              </View>
              <Text style={[styles.cancelReasonText, active && styles.cancelReasonTextActive]} translate>{itemReason}</Text>
            </FastPressable>
          );
        })}
      </View>
      {reason === 'Другое' ? (
        <TextInput
          value={other}
          onChangeText={onOtherChange}
          maxLength={160}
          placeholder="Укажите причину"
          placeholderTextColor={colors.textLight}
          style={styles.cancelReadyInput}
        />
      ) : null}
      </> : null}
    </BottomSheet>
  );
}

function PartialRejectionScreen({
  order,
  busy,
  onReplacePress,
  onRemove,
  onContinue,
  onCancel,
  administratorSheet,
}: {
  order: Order;
  busy: boolean;
  onReplacePress: (item: OrderItem) => void;
  onRemove: (item: OrderItem) => void;
  onContinue: () => void;
  onCancel: () => void;
  administratorSheet: React.ReactNode;
}) {
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const rejectedItems = order.items.filter(
    (item) => item.status === 'rejected' && (item.rejectionDecision == null || item.rejectionDecision === 'pending'),
  );
  const activeTotal = activeItems.reduce((sum, item) => sum + Number(item.finalPrice), 0);

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <View style={styles.titleRow}>
        <Text style={styles.partialTitle} translate>
          Заказ {displayOrderNumber(order.orderNumber)}{' '}
          <Text style={styles.partialTitleMuted}>
            {orderLocation(order)}
          </Text>
        </Text>
        <View style={styles.rejectBadge}>
          <Text style={styles.rejectBadgeText} translate>Отказ кухни</Text>
        </View>
      </View>

      <SheetScrollView contentContainerStyle={styles.partialList} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionTitle} translate>1. Активные блюда</Text>
        <View style={styles.partialStack}>
          {activeItems.map((item) => (
            <View key={item.id} style={styles.activeItemCard}>
              <Text style={styles.partialItemName} numberOfLines={1}>{orderItemName(item)}</Text>
              <Text style={styles.partialQty}>×{item.quantity}</Text>
              <Text style={styles.partialPrice}>{money(item.finalPrice)}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.sectionTitle} translate>2. Требуют решения</Text>
        <View style={styles.partialStack}>
          {rejectedItems.map((item) => (
            <View key={item.id} style={styles.rejectedDecisionCard}>
              <View style={styles.rejectedTopRow}>
                <Text style={styles.rejectedDecisionName} numberOfLines={1}>{orderItemName(item)}</Text>
                <Text style={styles.partialQtyStrong}>×{item.quantity}</Text>
                <Text style={styles.rejectedDecisionPrice}>{money(item.finalPrice)}</Text>
                <Text style={styles.rejectedStatus} translate>Отказано</Text>
              </View>
              <View style={styles.rejectActions}>
                <FastPressable disabled={busy} onPress={() => onReplacePress(item)} style={styles.replaceBtn}>
                  <Text style={styles.replaceBtnText} translate>Заменить</Text>
                </FastPressable>
                <FastPressable disabled={busy} onPress={() => onRemove(item)} style={styles.removeBtn}>
                  <Text style={styles.removeBtnText} translate>Убрать</Text>
                </FastPressable>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.partialTotalBlock}>
          <Text style={styles.totalLabel} translate>Итого</Text>
          <NumberTicker value={activeTotal} style={styles.totalValue} digitHeight={26} />
        </View>

        <Text style={styles.sectionTitle} translate>3. Решение</Text>
        <View style={styles.warningBox}>
          <WarningTriangleIcon />
          <Text style={styles.warningText} translate>Кухня отказала часть заказа. Решите по каждой отказанной позиции.</Text>
        </View>
        <Button title="Продолжить без отказанных блюд" fontWeight="600" onPress={onContinue} loading={busy} style={styles.partialContinueBtn} />
        <FastPressable disabled={busy} onPress={onCancel} style={styles.cancelWholeBtn}>
          <Text style={styles.cancelWholeText} translate>Отменить весь заказ</Text>
        </FastPressable>
      </SheetScrollView>
      {administratorSheet}
    </SafeAreaView>
  );
}

function WarningTriangleIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="m21.7 18.6-8.5-15a1.4 1.4 0 0 0-2.4 0l-8.5 15A1.4 1.4 0 0 0 3.5 21h17a1.4 1.4 0 0 0 1.2-2.4Z"
        stroke={colors.warning}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M12 9v4M12 17h.01" stroke={colors.warning} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  guestHead: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, borderRadius: 8, backgroundColor: colors.background,
    paddingHorizontal: spacing.md, paddingVertical: 6, marginBottom: 6 },
  guestHeadGap: { marginTop: spacing.sm },
  guestHeadText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  guestHeadName: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  pickBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pickBoxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  pickSpacer: { width: 22 },
  pickBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pickAll: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, paddingRight: spacing.sm },
  pickAllText: { fontSize: fontSize.md, fontWeight: '500', color: colors.textPrimary },
  pickCount: { marginLeft: 'auto', fontSize: fontSize.sm, color: colors.textMuted },
  pickClose: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  familyChecks: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  safe: { flex: 1, backgroundColor: colors.white },
  till: { flex: 1 },
  safeWide: { width: '100%', maxWidth: 576, alignSelf: 'center', marginVertical: 8, padding: 8, borderRadius: 16, borderWidth: 1,
    borderColor: 'rgba(226,232,240,0.6)', ...cardShadow },
  // PWA OrderPanel: pb-1 text-xs text-text-secondary above the title.
  orderSource: { paddingBottom: 4, fontSize: fontSize.xs, lineHeight: 16, color: colors.textSecondary },
  titleBlock: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingTop: 4,
    paddingBottom: 5,
    gap: 4,
  },
  titleMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingTop: 4,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  titleWithStatus: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { flexShrink: 1, flexGrow: 1, fontSize: 15, lineHeight: 19, fontWeight: '600', color: colors.textPrimary },
  inlineBadges: { minWidth: 0, maxWidth: '55%' },
  checkSelect: { height: 36, width: '100%', maxWidth: 208, marginTop: spacing.sm },
  deliveryBox: { marginBottom: spacing.sm, gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  deliveryAddress: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  deliveryContacts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
  deliveryContact: { fontSize: fontSize.sm, color: colors.textSecondary },
  deliveryPhone: { fontSize: fontSize.sm, color: colors.primary },
  cancellationRequested: { marginTop: 4, fontSize: 12, fontWeight: '500', color: colors.warning },
  // PWA: «С собой» bg-primary/10 text-primary, «Упаковано» bg-green-50 text-green-600; px-1.5 py-0.5 text-[11px] font-semibold.
  itemBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  takeawayBadge: { borderRadius: 6, backgroundColor: colors.primarySoft, paddingHorizontal: 6, paddingVertical: 2 },
  takeawayBadgeText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  packedBadge: { borderRadius: 6, backgroundColor: '#F0FDF4', paddingHorizontal: 6, paddingVertical: 2 },
  packedBadgeText: { fontSize: 11, fontWeight: '600', color: colors.green600 },
  // Список позиций и радиальное меню поверх него; zIndex — чтобы меню, заходя на итоги, было над ними.
  listArea: { flex: 1, minHeight: 0, zIndex: 1 },
  listMenuRoom: { paddingBottom: MENU_ROOM },
  feeName: { flex: 1, minWidth: 0, marginRight: spacing.sm },
  closedInfoBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 12, backgroundColor: colors.background,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  closedInfoText: { flex: 1, fontSize: fontSize.sm, color: colors.textSecondary },
  selectedItems: { maxHeight: 192, flexGrow: 0, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.background },
  selectedItemsContent: { gap: 4, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  selectedItemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  selectedItemName: { flexShrink: 1, minWidth: 0, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  selectedItemMeta: { flexShrink: 0, fontSize: fontSize.sm, color: colors.textMuted },
  statusBody: { gap: spacing.md },
  statusChoices: { flexDirection: 'row', gap: spacing.sm },
  statusChoice: { flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  statusChoiceCurrent: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  statusChoiceOff: { opacity: 0.5 },
  statusChoiceText: { fontSize: 15, fontWeight: '500', color: colors.textSecondary },
  statusChoiceTextCurrent: { color: colors.primary },
  statusNote: { fontSize: fontSize.sm, color: colors.textMuted },
  footerActions: { marginTop: spacing.sm, gap: spacing.sm },
  feeLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  preReceiptCompact: { flexShrink: 0, paddingHorizontal: 16 },
  preReceiptWide: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm },
  waitingPaymentBox: { flex: 1, minHeight: 48, borderRadius: radius.md, backgroundColor: '#FAF5FF', alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  waitingPaymentText: { fontSize: fontSize.sm, color: '#9333EA', textAlign: 'center' },
  titleMuted: { fontSize: 13, fontWeight: '400', color: colors.textMuted },
  titleActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  statusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', minHeight: 20 },
  // PWA OrderPanel QR badge: px-2 py-0.5 text-[11px] font-semibold rounded-md.
  qrBadge: { borderRadius: 6, backgroundColor: colors.primarySoft, paddingHorizontal: 8, paddingVertical: 2 },
  qrBadgeText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  // A phone target: 36 high with a 14 px label (was 28 with 12 px).
  editOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  editOrderText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  list: { paddingHorizontal: spacing.sm, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: spacing.sm },
  // Each dish is a finger-sized row: at least 56 high, 16 px name and price.
  itemCard: {
    minHeight: 56,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
    gap: 4,
  },
  itemCardSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  itemCardRejected: {
    borderColor: 'rgba(239,68,68,0.30)',
    backgroundColor: 'rgba(239,68,68,0.05)',
  },
  itemMainRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  itemName: { flex: 1, fontSize: fontSize.md, color: colors.textPrimary },
  itemRejectedName: { color: colors.danger, textDecorationLine: 'line-through' },
  itemQty: { fontSize: fontSize.base, color: colors.textSecondary },
  itemRight: { alignItems: 'flex-end', gap: 2, minWidth: 84 },
  itemPrice: { fontSize: fontSize.md, fontWeight: '500', color: colors.textPrimary },
  itemDone: { fontSize: 13, color: colors.success, fontWeight: '600' },
  itemCooking: { fontSize: 13, color: colors.textMuted, fontWeight: '500' },
  itemRejected: { fontSize: 13, color: colors.danger, fontWeight: '500' },
  itemExtra: { gap: 6, marginTop: 6 },
  setParts: {
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(226,232,240,0.70)',
    borderRadius: radius.sm,
    backgroundColor: 'rgba(255,255,255,0.70)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  setPartRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  setPartName: { flex: 1, minWidth: 0, fontSize: 12, color: colors.textSecondary },
  setPartRejectedName: { color: colors.danger, textDecorationLine: 'line-through' },
  setPartOld: { color: colors.textMuted, textDecorationLine: 'line-through' },
  setPartArrow: { color: colors.textMuted },
  setPartNew: { color: colors.primary, fontWeight: '500' },
  setPartQty: { fontSize: 11, color: colors.textMuted },
  setPartStatus: {
    flexShrink: 0,
    borderRadius: 6,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  setPartStatusDone: { backgroundColor: '#F0FDF4' },
  setPartStatusDanger: { backgroundColor: 'rgba(239,68,68,0.05)' },
  setPartStatusCooking: { backgroundColor: colors.background },
  setPartStatusText: { fontSize: 11, fontWeight: '600', color: colors.warning },
  setPartStatusTextDone: { color: colors.green600 },
  setPartStatusTextDanger: { color: colors.danger },
  setPartStatusTextCooking: { color: colors.textSecondary },
  itemComment: { fontSize: 12, color: colors.textMuted },
  itemRejectReason: { fontSize: 12, color: colors.danger },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: 0,
    gap: 4,
  },
  // PWA OrderPanel «Нельзя перейти к оплате»: bg-warning/10 rounded-xl px-3 py-2, no border.
  servedWarning: { borderRadius: 12, backgroundColor: colors.warningSoft, paddingHorizontal: 12, paddingVertical: 8 },
  servedWarningText: { fontSize: fontSize.sm, color: colors.warning },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 15, fontWeight: '500', color: colors.textSecondary },
  totalValue: { fontSize: 20, fontWeight: '600', color: colors.textPrimary },
  actions: { flexDirection: 'row', gap: spacing.sm },
  preReceiptBtn: {
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preReceiptBtnDisabled: { opacity: 0.5 },
  preReceiptText: { flexShrink: 1, color: colors.primary, fontSize: fontSize.base, fontWeight: '500' },
  qrInfoBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(0,91,255,0.2)',
    backgroundColor: colors.primaryFaint,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  qrInfoText: { fontSize: fontSize.sm, color: colors.primary, lineHeight: 18 },
  orderComment: {
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: fontSize.sm,
    color: colors.textSecondary,
  },
  statusInfoBox: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  // PWA `btn btn-lg bg-success`: «Курьер оплатил».
  courierPaidBtn: { backgroundColor: colors.success },
  statusInfoText: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center' },
  rejectedInfoBox: {
    borderRadius: radius.md,
    backgroundColor: 'rgba(239,68,68,0.05)',
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  rejectedInfoText: { fontSize: fontSize.sm, color: colors.danger },
  cancelReadyFooter: { gap: spacing.sm },
  cancelReadyDish: { marginBottom: spacing.md },
  // PWA OrderPanel «Действие с блюдом»: name font-medium, «Причина отмены» mb-2 font-medium, rows px-3 py-2.5.
  cancelReadyName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  cancelReadyMeta: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted },
  cancelReadyLabel: { marginBottom: spacing.sm, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  cancelReasonList: { gap: spacing.sm },
  cancelReasonRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  cancelReasonRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  cancelRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.slate300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelRadioActive: { borderColor: colors.primary },
  cancelRadioDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.primary },
  cancelReasonText: { fontSize: fontSize.base, color: colors.textSecondary },
  cancelReasonTextActive: { color: colors.textPrimary },
  // .input mt-2: h-11 px-3.5 rounded-xl border bg-white text-[15px].
  cancelReadyInput: {
    height: 44,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: fontSize.base,
    color: colors.textPrimary,
  },
  partialList: { paddingHorizontal: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.lg, gap: spacing.sm },
  partialTitle: { flexShrink: 1, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  partialTitleMuted: { fontSize: fontSize.sm, fontWeight: '400', color: colors.textMuted },
  sectionTitle: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  partialStack: { gap: spacing.sm },
  activeItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  partialItemName: { flex: 1, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  partialQty: { minWidth: 32, textAlign: 'right', fontSize: fontSize.sm, color: colors.textMuted },
  partialQtyStrong: { minWidth: 28, textAlign: 'right', fontSize: fontSize.sm, fontWeight: '700', color: colors.textPrimary },
  partialPrice: { minWidth: 68, textAlign: 'right', fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  rejectedDecisionCard: {
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.24)',
    borderRadius: radius.sm,
    backgroundColor: 'rgba(239,68,68,0.035)',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.sm,
  },
  rejectedTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rejectedDecisionName: { flex: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, textDecorationLine: 'line-through' },
  rejectedDecisionPrice: { minWidth: 62, textAlign: 'right', fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  rejectedStatus: { fontSize: 12, fontWeight: '600', color: colors.danger },
  rejectActions: { flexDirection: 'row', gap: spacing.sm },
  replaceBtn: {
    height: 32,
    minWidth: 104,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replaceBtnText: { color: colors.primary, fontSize: fontSize.sm, fontWeight: '700' },
  removeBtn: {
    height: 32,
    minWidth: 84,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtnText: { color: colors.danger, fontSize: fontSize.sm, fontWeight: '700' },
  partialTotalBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    borderRadius: radius.sm,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  warningText: { flex: 1, fontSize: 13, color: colors.warning, lineHeight: 20 },
  partialContinueBtn: { height: 44 },
  cancelWholeBtn: { height: 36, alignItems: 'center', justifyContent: 'center' },
  cancelWholeText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.danger },
  rejectBadge: {
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.25)',
    borderRadius: 8,
    backgroundColor: 'rgba(239,68,68,0.05)',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  rejectBadgeText: { fontSize: 12, fontWeight: '500', color: colors.danger },
});
