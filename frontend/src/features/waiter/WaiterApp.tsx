import { currentModifiersForRepeat, dishModifiersQuery } from './modifier-configuration';
import { ModifierPicker } from './ModifierPicker';
import type { CartModifiers } from './cart';
import { usePublicSettings } from '@/features/settings/api';
import { waiterItemPermission, waiterOrderPermission } from '@/lib/order-permissions';
import { CASHIER_ACTIONS } from '@/lib/permissions';
import { awaitsAtlasCourier, courierMayPay, externalPaymentLabel, isAtlasOrder } from '@/lib/atlas-order';
import { cloneElement, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Order, CartLine, Dish, DishVariant, ReceiptPrintType, WaiterShift } from '@/types';
import { useAuth } from '@/store/auth';
import { ActionCancelled, apiError } from '@/lib/api';
import { isAxiosError } from 'axios';
import { clientId } from '@/lib/id';
import { displayOrderNumber, orderPlaceLabel, tableLabel, timeHM } from '@/lib/format';
import { ORDER_STATUS } from '@/lib/status';
import { isWideTerminal, useWideTerminal } from '@/lib/terminal-layout';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { hasTickets, usePreparationStations, usePreparationStationUpdates } from '@/features/kitchen/stations';
import { useWaiterPushNotifications } from '@/lib/push';
import { useNotifications } from '@/store/notifications';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { BrandLogo } from '@/components/BrandLogo';
import { FullScreenLoader, Spinner } from '@/components/Spinner';
import type { SheetAction } from '@/components/ActionSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Modal } from '@/components/Modal';
import { IconEdit, IconPrinter, IconTables, IconUsers, IconX } from '@/features/admin/components/icons';
import { SlidingTabs } from '@/components/SlidingTabs';
import { useOrderReceiptPrinter } from './useOrderReceiptPrinter';
import { NumberTicker } from '@/components/NumberTicker';
import { useCartUndo } from './useCartUndo';
import { useCart, cartLineKey, cartLineKeyFromParts, cartLineName, cartTotals, currentTableGuest, hasTableDraft, tableGuestNumbers } from './cart';
import { GuestStrip, type PhoneGuests } from './GuestParts';
import { useWaiterRealtime } from './useWaiterRealtime';
import { useOrderPolicies } from './useOrderPolicies';
import {
  useHalls,
  useCategories,
  posDishesQuery,
  usePosOrderSources,
  useActiveOrders,
  useCurrentShift,
  useCreateOrder,
  useAddItems,
  useEditOrder,
  usePickedUp,
  useServed,
  useTicketsReady,
  useRepeatTickets,
  useAtlasComplete,
  useAtlasCourierPaid,
  useAtlasHandover,
  useToPayment,
  useResolvePartialRejection,
  useClaimQrOrder,
  useRemoveRejectedItem,
  useCancelReadyItem,
  useUpdateItemsService,
  useRequestItemStatus,
  useLastClosedOrder,
  type ItemServicePatch,
  useReplaceRejectedItem,
  useCancelOrder,
  useCallAdministrator,
  useStartShift,
  useEndShift,
  useCloseTable,
  useMoveTable,
  useTransferTable,
  useAvailableWaiters,
  useCreateReceiptPrintRequest,
  fetchReceipt,
  type ArchivePerson,
  type AvailableWaiter,
} from './api';
import { orderType, orderTypeLabel, OrderTypeSelect, type TerminalOrderType } from './OrderFulfillmentFields';
import { useReceiptPrint } from './receiptPrint';
import { TablesGrid, useTableViewer } from './TablesGrid';
import { PosBoard, type BoardView } from './pos/PosBoard';
import { PosOrder, type PosAction } from './pos/PosOrder';
import { AtlasHandoverDialog } from './AtlasHandoverDialog';
import { PosMoveItems } from './pos/PosMoveItems';
import { PosMoveTable, PosTransferTable } from './pos/PosTableScreens';
import { PosPage } from './pos/PosParts';
import { DishMenu } from './DishMenu';
import type { VariantPick } from './VariantPickerSheet';
import { CartPanel } from './CartPanel';
import { CartSheet } from './CartSheet';
import { cartStations } from '@/lib/prep-station';
import { OrderPanel } from './OrderPanel';
import { OrdersList } from './OrdersList';
import { OrdersPage } from '@/features/admin/pages/OrdersPage';
import { WaiterProfile } from './WaiterProfile';
import { WaiterCabinet } from './WaiterCabinet';
import { WaiterOrderArchive } from './WaiterOrderArchive';
import { PosArchive } from './pos/PosArchive';
import { PosProfile } from './pos/PosProfile';
import { TerminalFunctions, TerminalFunctionsButton } from './TerminalFunctions';
import { useRefundUpdates, useTillRefundQueueUpdates } from '@/features/refunds/api';
import { useItemCancellationUpdates, useRequestItemCancellation } from '@/features/requests/item-cancellations';
import { TerminalReport } from './TerminalReport';
import { AutoLockDialog } from './AutoLockDialog';
import { leaveTerminal, lockTerminal } from './lockTerminal';
import { useTerminalLock } from '@/store/terminalLock';
import { CashShiftBanner, useCashShiftAccess, useCashShiftState, type CashShiftEditor } from '@/features/settings/CashShiftControls';
import { WorkspaceLinks } from '@/components/WorkspaceLinks';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import { PaymentModal } from './PaymentModal';
import { SplitOrderModal } from './SplitOrderModal';
import { MoveItemsModal } from './MoveItemsModal';
import { canSplitAmount, canSplitOrder, type AmountSplitMode, type SplitMode } from './splitBillModel';
import { ReceiptPrintSheet } from './ReceiptPrintSheet';
import { PrintRequestsStrip, PrintRequestsWindow } from './PrintRequests';
import { useWaitingPrintRequests } from './receiptRequests';
import { ShiftSummaryModal } from './ShiftSummaryModal';
import { ShiftRequiredScreen } from './ShiftRequiredScreen';
import { useShiftStartRequest } from '@/features/settings/work-shift-request';
import { CancelOrderModal } from './CancelOrderModal';
import { cancelledPart, portionsText, type CancelLine } from './CancelPortions';
import { InsufficientPermissionsModal } from './InsufficientPermissionsModal';
import {
  TableActionsMenu,
  TableSelectButton,
  TableSelectModal,
  CloseTableModal,
  MoveTableModal,
  TransferTableModal,
} from './TableActions';
import './terminal-dialogs.css';

type Tab = 'tables' | 'menu' | 'cart' | 'orders' | 'profile';

/** Сколько секунд показывается блок отмены действия, прежде чем отмена заказа уйдёт на сервер. */
const CANCEL_UNDO_SECONDS = 6;
type PendingCancel = { order: Order; reason: string; deadline: number };
type ReplacementTarget = { order: Order; item: Order['items'][number] };
const checkFamily = (order: Order) => order.splitFromOrderId ?? order.id;

export function WaiterApp() {
  // A tablet or a desktop shows the cash desk: a board of orders and an order screen made of tiles (./pos).
  const wideLayout = useWideTerminal();
  useWaiterRealtime();
  useRefundUpdates('terminal');
  useTillRefundQueueUpdates(wideLayout);
  useItemCancellationUpdates('terminal');
  const settings = usePublicSettings();
  // «Гостевая система»: блюда стола записываются на гостей — на кассе и на телефоне официанта.
  const guestMode = !!settings.data?.guestSystem;
  useEffect(() => { useCart.getState().setGuestMode(guestMode); }, [guestMode]);
  const user = useAuth((s) => s.user);
  const push = useNotifications((s) => s.push);
  const dropActions = useNotifications((s) => s.dropActions);
  const cartUndo = useCartUndo();
  const t = useT();
  const { canAction, canOwnerOperation } = usePermissions();
  // A plain waiter works from the bottom tabs only. The terminal always runs as WAITER (workspaceRole), so the
  // account role and its cashier rights decide: cashiers, admins and owners keep the «Функции» menu.
  const waiterRole = user?.role === 'WAITER' && !CASHIER_ACTIONS.some((action) => canAction(action));
  const canCreateDelivery = canAction('createDeliveryOrders');
  // «Кто принимает оплату»: while the till takes payment a waiter only serves; the server refuses him too.
  const canTakePayment = canAction('acceptOrderPayments') && (!waiterRole || settings.data?.paymentTaker !== 'register');
  const canPrintReceipts = canAction('printReceipts');
  const canHandlePrintQueue = canPrintReceipts && canOwnerOperation('printRequests');
  const canRequestPrint = canAction('requestReceiptPrints');
  const pushNotifications = useWaiterPushNotifications(!!user);

  const hallsQ = useHalls();
  const queryClient = useQueryClient();
  const sourcesQ = usePosOrderSources();
  const ordersQ = useActiveOrders();
  const trackShift = user?.permissions?.workShiftRequired !== false;
  const currentShiftQ = useCurrentShift(trackShift);
  const shiftRequest = useShiftStartRequest(trackShift && currentShiftQ.isSuccess && !currentShiftQ.data);

  const cart = useCart();
  const create = useCreateOrder();
  const addItems = useAddItems();
  const editOrder = useEditOrder();
  const pickedUp = usePickedUp();
  const served = useServed();
  const ticketsReady = useTicketsReady();
  const repeatTickets = useRepeatTickets();
  const stationsQ = usePreparationStations();
  usePreparationStationUpdates();
  const atlasComplete = useAtlasComplete();
  const atlasCourierPaid = useAtlasCourierPaid();
  const toPayment = useToPayment();
  const resolvePartialRejection = useResolvePartialRejection();
  const claimQrOrder = useClaimQrOrder();
  const removeRejectedItem = useRemoveRejectedItem();
  const cancelReadyItem = useCancelReadyItem();
  const updateItemsService = useUpdateItemsService();
  const requestItemStatus = useRequestItemStatus();
  const lastClosedQ = useLastClosedOrder(user?.role === 'WAITER');
  const lastClosed = lastClosedQ.data ?? null;
  const replaceRejectedItem = useReplaceRejectedItem();
  const cancelOrder = useCancelOrder();
  const administratorCall = useCallAdministrator();
  const startShift = useStartShift();
  const endShift = useEndShift();
  const closeTable = useCloseTable();
  const moveTable = useMoveTable();
  const transferTable = useTransferTable();
  const createPrintRequest = useCreateReceiptPrintRequest();
  const beginPrint = useReceiptPrint((s) => s.begin);
  const printOrderReceipt = useOrderReceiptPrinter();
  const [printQueueOpen, setPrintQueueOpen] = useState(false);
  const printRequests = useWaitingPrintRequests(canHandlePrintQueue);
  const [reportOpen, setReportOpen] = useState(false);
  const [autoLockOpen, setAutoLockOpen] = useState(false);
  const [foreignShiftOpen, setForeignShiftOpen] = useState(false);
  const [functionsOpen, setFunctionsOpen] = useState(false);
  /** Выдача заказа курьеру Atlas по коду, который он называет. Запрос живёт здесь: выданный заказ уходит из списка,
   * касса на миг показывает загрузку меню, и окно с итогом монтируется заново — итог берётся из запроса. */
  const [handoverOpen, setHandoverOpen] = useState(false);
  const atlasHandover = useAtlasHandover();
  const openHandover = () => {
    atlasHandover.reset();
    setHandoverOpen(true);
  };
  const [cashShiftEditor, setCashShiftEditor] = useState<CashShiftEditor | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const tableViewerId = useTableViewer();
  const cashShiftAccess = useCashShiftAccess();
  const cashShiftQ = useCashShiftState(wideLayout && cashShiftAccess.canView);
  const pinUserId = useTerminalLock((s) => s.pinUserId);
  const autoLockMinutes = useTerminalLock((s) => s.autoLockMinutes);
  // Cashiers who take turns with a PIN each keep a cash shift of their own: the one who came does not take money
  // into the shift of the one who left. Those who cannot open a shift keep paying into the open one.
  const openCashShift = cashShiftQ.data?.enabled ? cashShiftQ.data.current : null;
  const foreignCashShift = user && pinUserId === user.id && cashShiftAccess.canManage && openCashShift
    && openCashShift.openedById !== user.id ? openCashShift : null;

  // The register locks itself after the chosen time without a touch. Silent: with nobody to let back in it stays open.
  useEffect(() => {
    if (!wideLayout || !autoLockMinutes) return;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { lockTerminal().catch(() => undefined); }, autoLockMinutes * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, arm, { capture: true, passive: true });
    arm();
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, arm, { capture: true });
    };
  }, [wideLayout, autoLockMinutes]);
  const [boardView, setBoardView] = useState<BoardView>('orders');
  const [archivePerson, setArchivePerson] = useState<ArchivePerson | null>(null);
  const [lockOpen, setLockOpen] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);

  const [tab, setTab] = useState<Tab>(() => isWideTerminal() ? 'orders' : 'tables');
  const [viewingOrderId, setViewingOrderId] = useState<string | null>(null);
  const [selectedCheckId, setSelectedCheckId] = useState<string | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [paymentSplitMode, setPaymentSplitMode] = useState<AmountSplitMode>();
  const [splitOrder, setSplitOrder] = useState<Order | null>(null);
  // «Перенести на другой стол»: заказ и блюда, отмеченные заранее.
  const [moveItems, setMoveItems] = useState<{ order: Order; itemIds: string[] } | null>(null);
  const editingOrderId = cart.editingOrderId;
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [administratorCallTarget, setAdministratorCallTarget] = useState<{ order: Order; lines?: CancelLine[] } | null>(null);
  const itemCancellation = useRequestItemCancellation();
  const orderPolicies = useOrderPolicies();
  const [pendingCancel, setPendingCancel] = useState<PendingCancel | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cabinetOpen, setCabinetOpen] = useState(false);
  const [orderArchiveOpen, setOrderArchiveOpen] = useState(false);
  const [showAllOrders, setShowAllOrders] = useState(false);
  const [shiftSummary, setShiftSummary] = useState<WaiterShift | null>(null);
  const [tableModal, setTableModal] = useState<'close' | 'move' | 'transfer' | null>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [pendingTableId, setPendingTableId] = useState<string | null>(null);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);
  const [modifierLine, setModifierLine] = useState<CartLine | null>(null);
  const [replacementTarget, setReplacementTarget] = useState<ReplacementTarget | null>(null);
  const [idemKey, setIdemKey] = useState(() => clientId());
  const [deliveryIdemKey, setDeliveryIdemKey] = useState(() => clientId());
  const returnTable = useRef<string | null>(null);
  const [choosingDineInTable, setChoosingDineInTable] = useState(false);
  const [addItemsIdemKey, setAddItemsIdemKey] = useState(() => clientId());
  // Пока идёт запуск смены, оверлей «Смена не начата» удерживается до конца анимации.
  const [shiftBusy, setShiftBusy] = useState(false);

  const availableWaitersQ = useAvailableWaiters(tableModal === 'transfer');

  const halls = hallsQ.data ?? [];
  const orders = ordersQ.data ?? [];
  const activeShift = currentShiftQ.data ?? null;
  // Смена не начата → показываем экран-оверлей «Смена не начата» поверх контента вкладок.
  // Профиль остаётся доступным (там можно начать смену, посмотреть свои данные, выйти).
  const shiftActive = !!activeShift && activeShift.status === 'active';
  const canWork = !trackShift || shiftActive;
  const showShiftGate = trackShift && (!shiftActive || shiftBusy) && tab !== 'profile';

  // Самый свежий активный заказ по каждому столу (бэкенд отдаёт по убыванию даты).
  const ordersByTable = useMemo(() => {
    const m = new Map<string, Order>();
    for (const o of orders) if (orderType(o.source) === 'dine_in' && !m.has(o.table.id)) m.set(o.table.id, o);
    return m;
  }, [orders]);


  const selectedTableId = cart.target?.kind === 'table' ? cart.target.tableId : null;
  const deliveryCart = cart.target?.kind === 'delivery' ? cart.target : null;
  const newDelivery = !!deliveryCart && !deliveryCart.orderId;
  const selectedTable = halls.flatMap((h) => h.tables).find((t) => t.id === selectedTableId) ?? null;
  const menuHasTarget = !!selectedTable || !!deliveryCart;
  const selectedHallName = selectedTable
    ? halls.find((h) => h.id === selectedTable.hallId)?.name
    : undefined;
  const selectedCheck = selectedCheckId ? orders.find((order) => order.id === selectedCheckId && order.table.id === selectedTableId) : undefined;
  const activeOrder = selectedTableId ? selectedCheck ?? ordersByTable.get(selectedTableId)
    : deliveryCart?.orderId ? orders.find((order) => order.id === deliveryCart.orderId) : undefined;
  const menuOrder = replacementTarget?.order ?? activeOrder;
  const menuSource = menuOrder ? menuOrder.orderSourceId ?? null : cart.orderSourceId;
  const categoriesQ = useCategories(menuSource, menuOrder?.id);
  const dishesQ = useQuery(posDishesQuery(menuSource, menuOrder?.id));
  const sourceConflict = !!activeOrder && !!cart.lines.length && cart.orderSourceId !== (activeOrder.orderSourceId ?? null);
  useEffect(() => setModifierLine(null), [menuSource, menuOrder?.id]);
  useEffect(() => {
    if (activeOrder && !cart.lines.length && cart.orderSourceId !== (activeOrder.orderSourceId ?? null)) {
      cart.setOrderSource(activeOrder.orderSourceId ?? null);
    }
  }, [activeOrder, cart]);
  // An Atlas order keeps the composition the client ordered and paid in Atlas: nothing is added to it here.
  const canUseMenu = !!(selectedTable || (newDelivery ? canCreateDelivery : deliveryCart && activeOrder))
    && !(activeOrder && isAtlasOrder(activeOrder));
  const editing = !!editingOrderId && !!activeOrder && activeOrder.id === editingOrderId;
  // Sent order items (orderItemId) belong to an open edit only. A table draft that still holds them after the
  // edit ended (another table or order was picked) drops them, so they are never sent again as additions.
  const staleEditLines = !editing && (!editingOrderId || !!activeOrder) && cart.lines.some((line) => line.orderItemId);
  useEffect(() => {
    if (staleEditLines && useCart.getState().lines === cart.lines) cart.replaceLines(cart.lines.filter((line) => !line.orderItemId), cart.comment);
  }, [staleEditLines, cart]);
  // «Гостевая система» на телефоне официанта: полоса гостей над меню, корзина по гостям (на кассе гостей ведёт PosOrder).
  const guestView = guestMode && !wideLayout && cart.target?.kind === 'table';
  const guestSentItems = guestView && !editing ? menuOrder?.items : undefined;
  const guestList = useMemo(() => guestView ? tableGuestNumbers(guestSentItems ?? [], cart.lines, cart.guests) : [],
    [guestView, guestSentItems, cart.lines, cart.guests]);
  // Until a guest is picked the menu adds to the last one; the order may load after the table is opened, so the
  // guest is written down only when a dish is added (pickCurrentGuest), never guessed from a half-loaded order.
  const currentGuest = guestView ? currentTableGuest(guestList, cart.guest) : undefined;
  const pickCurrentGuest = () => {
    if (currentGuest !== undefined && useCart.getState().guest !== currentGuest) useCart.getState().setGuest(currentGuest);
  };
  const phoneGuests: PhoneGuests | undefined = guestView && currentGuest !== undefined ? {
    list: guestList,
    current: currentGuest,
    sent: new Set((guestSentItems ?? []).filter((item) => item.status !== 'cancelled' && item.status !== 'rejected').map((item) => item.guestNumber ?? 1)),
    select: cart.setGuest,
    add: () => cart.addGuest(Math.max(...guestList) + 1, guestList),
    remove: cart.removeGuest,
  } : undefined;
  // An empty cart closes by itself (a new delivery opens empty on purpose), and the menu with no table to serve
  // (the table was closed, or never picked) goes back to the tables.
  useEffect(() => { if (cartSheetOpen && !cart.lines.length && !newDelivery) setCartSheetOpen(false); }, [cartSheetOpen, cart.lines.length, newDelivery]);
  useEffect(() => { if (!wideLayout && tab === 'menu' && !menuHasTarget && !hallsQ.isLoading) setTab('tables'); }, [wideLayout, tab, menuHasTarget, hallsQ.isLoading]);
  // The menu cards count and take away the dishes of the guest picked above them.
  const menuLines = useMemo(() => currentGuest === undefined ? cart.lines
    : cart.lines.filter((line) => (line.guestNumber ?? 1) === currentGuest), [cart.lines, currentGuest]);

  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of menuLines) {
      map[l.dish.id] = (map[l.dish.id] ?? 0) + l.quantity;
      if (l.variant) {
        map[l.variant.id] = (map[l.variant.id] ?? 0) + l.quantity;
      }
    }
    return map;
  }, [menuLines]);

  // Сколько разных строк корзины у блюда (для блюд с размерами: одна строка —
  // можно показать «минус», несколько размеров — убираем их в корзине).
  const cartLineCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of menuLines) map[l.dish.id] = (map[l.dish.id] ?? 0) + 1;
    return map;
  }, [menuLines]);

  // Уменьшить количество с карточки меню: если у блюда ровно одна строка
  // в корзине (обычное блюдо или один выбранный размер) — уменьшаем её.
  const decDishFromMenu = (dishId: string) => {
    const lines = menuLines.filter((l) => l.dish.id === dishId);
    if (lines.length === 1) cartUndo.dec(cartLineKey(lines[0]));
  };

  const roundCart = activeOrder ? editing && activeOrder.roundOrderTotal : settings.data?.roundOrderTotal;
  // Последний закрытый заказ открывается из «Заказов» без выбора стола: его нет среди активных.
  const viewingOrder = viewingOrderId
    ? orders.find((o) => o.id === viewingOrderId) ?? (lastClosed?.id === viewingOrderId ? lastClosed : undefined)
    : undefined;
  const displayedOrder = viewingOrder ?? activeOrder;
  const relatedChecks = !displayedOrder || displayedOrder.status === 'paid' || orderType(displayedOrder.source) !== 'dine_in' ? []
    : orders.filter((order) => checkFamily(order) === checkFamily(displayedOrder));
  const splitModes: SplitMode[] = [];
  if (displayedOrder && canTakePayment && canWork) {
    if (canSplitOrder(displayedOrder)) splitModes.push('items');
    if (canSplitAmount(displayedOrder)) splitModes.push('amount', 'equal');
  }
  const showCart = !viewingOrder && (cart.lines.length > 0 || !activeOrder);
  const activeNavTab: Tab = viewingOrder && tab === 'cart' ? 'orders' : tab;
  // Направления позиций корзины. Только «Без отправки» → готовить нечего,
  // кнопка вместо «Отправить на кухню» становится «Добавить в заказ».
  const cartStationInfo = cartStations(cart.lines, categoriesQ.data ?? []);
  const cartOnlyNone = cart.lines.length > 0 && !cartStationInfo.hasPrep;
  // Подпись отправки нового заказа: есть кухня (в т.ч. смешанно) → «на кухню»,
  // только бар → «в бар», только без отправки → «Добавить в заказ».
  const cartSendLabel = newDelivery
    ? t('Отправить заказ')
    : cartOnlyNone
    ? t('Добавить в заказ')
    : cartStationInfo.kitchen
      ? t('Отправить на кухню')
      : t('Отправить в бар');
  const cartSubmitLabel = editing
    ? t('Сохранить изменения')
    : activeOrder
      ? t('Добавить к заказу')
      : cartSendLabel;
  const ordersAttentionCount = orders.filter((o) =>
    o.requiresWaiterDecision || ['ready', 'rejected'].includes(o.status),
  ).length;
  const showPushBanner = ['default', 'error'].includes(pushNotifications.status);

  const actionPending =
    pickedUp.isPending ||
    served.isPending ||
    ticketsReady.isPending ||
    atlasComplete.isPending ||
    atlasCourierPaid.isPending ||
    toPayment.isPending ||
    resolvePartialRejection.isPending ||
    claimQrOrder.isPending ||
    removeRejectedItem.isPending ||
    cancelReadyItem.isPending ||
    replaceRejectedItem.isPending ||
    cancelOrder.isPending;
  const shiftPending = startShift.isPending || endShift.isPending;

  // Пока ждём окончания таймера отмены — тикаем раз в секунду (для обратного отсчёта)
  // и по истечении дедлайна фиксируем отмену на сервере. Хук должен идти ДО раннего
  // return ниже, иначе порядок хуков нарушится (белый экран).
  useEffect(() => {
    if (!pendingCancel) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const commit = setTimeout(() => {
      commitCancel(pendingCancel);
      setPendingCancel(null);
    }, Math.max(0, pendingCancel.deadline - Date.now()));
    return () => {
      clearInterval(tick);
      clearTimeout(commit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCancel]);

  // The cash desk shows one order at a time: an open order, or a table or a delivery being filled in.
  const posOrderOpen = wideLayout && !showShiftGate && tab !== 'profile'
    && (!!viewingOrder || ((tab === 'menu' || tab === 'cart') && (!!activeOrder || canUseMenu)));

  useEffect(() => {
    const hasMenuCartBar = !wideLayout && tab === 'menu' && !replacementTarget && !showShiftGate;
    document.documentElement.style.setProperty('--edu-ptt-floating-bottom', hasMenuCartBar ? '132px' : '76px');
    return () => {
      document.documentElement.style.removeProperty('--edu-ptt-floating-bottom');
    };
  }, [replacementTarget, showShiftGate, tab, wideLayout]);

  // Кнопка рации у официанта — только на «Столах», списке «Заказов» и «Профиле».
  // На подробном заказе, в меню/корзине, личном кабинете и экране «Смена не начата» её прячем.
  const radioButtonVisible =
    !showShiftGate &&
    (wideLayout ? !posOrderOpen && !(tab === 'orders' && showAllOrders) && !(tab === 'profile' && cabinetOpen)
      : activeNavTab === 'tables' ||
      (activeNavTab === 'orders' && !viewingOrder) ||
      (activeNavTab === 'profile' && !cabinetOpen));
  useEffect(() => {
    useRadioVisibility.getState().setWaiterButtonVisible(radioButtonVisible);
    return () => useRadioVisibility.getState().setWaiterButtonVisible(true);
  }, [radioButtonVisible]);

  if (hallsQ.isLoading || categoriesQ.isLoading || dishesQ.isLoading || currentShiftQ.isLoading) {
    return <FullScreenLoader />;
  }

  // Стол занят другим официантом → нельзя заходить. Возвращает имя владельца или null.
  function blockedByOther(tableId: string): string | null {
    const table = halls.flatMap((h) => h.tables).find((tbl) => tbl.id === tableId);
    const owner = table?.occupiedBy;
    // The till's cashier works on every table, whoever serves it.
    return owner && owner.id !== user?.id && !canAction('viewAllOrders') ? owner.name : null;
  }

  function selectTable(tableId: string) {
    const otherWaiter = blockedByOther(tableId);
    if (otherWaiter) {
      push({
        message: `Этот стол занят другим официантом: ${otherWaiter}`,
        type: 'error',
        at: new Date().toISOString(),
      });
      return;
    }
    setViewingOrderId(null);
    cart.endEditing();
    cart.selectTable(tableId);
    setTab(ordersByTable.has(tableId) ? 'cart' : 'menu');
  }

  // Смена стола прямо на экране меню (кнопка рядом с поиском).
  function pickMenuTable(tableId: string) {
    if (choosingDineInTable) {
      if (returnDraftToTable(tableId)) {
        setChoosingDineInTable(false);
        setTablePickerOpen(false);
      }
      return;
    }
    setTablePickerOpen(false);
    if (tableId === selectedTableId) return;
    const otherWaiter = blockedByOther(tableId);
    if (otherWaiter) {
      push({
        message: `Этот стол занят другим официантом: ${otherWaiter}`,
        type: 'error',
        at: new Date().toISOString(),
      });
      return;
    }
    // An order edit stays with its table: it is not a draft to move, and returning restores «Отмена».
    if (cart.lines.length === 0 || editing) cart.selectTable(tableId);
    // On a phone the dishes go along at once, with «Вернуть»; a question only when they would replace those picked there.
    else if (wideLayout || hasTableDraft(useCart.getState(), tableId)) setPendingTableId(tableId);
    else moveCartTo(tableId);
  }

  function moveCartTo(tableId: string) {
    const from = selectedTableId;
    const replaced = hasTableDraft(useCart.getState(), tableId);
    const table = halls.flatMap((hall) => hall.tables).find((row) => row.id === tableId);
    cart.moveDraftTo(tableId);
    setPendingTableId(null);
    if (!table || wideLayout) return;
    push({
      message: `${t('Корзина перенесена')}: ${tableLabel(table, t('Стол'))}`, type: 'success', at: new Date().toISOString(),
      action: from && !replaced ? { label: 'Вернуть', run: () => {
        const now = useCart.getState();
        if (now.target?.kind === 'table' && now.target.tableId === tableId && !hasTableDraft(now, from)) now.moveDraftTo(from);
      } } : undefined,
    });
  }

  function startDelivery() {
    if (!canCreateDelivery || !canWork) return;
    setViewingOrderId(null);
    cart.endEditing();
    setReplacementTarget(null);
    cart.select({ kind: 'delivery' });
    setTab('menu');
  }

  function returnDraftToTable(tableId: string) {
    if (!ordersByTable.has(tableId) && !blockedByOther(tableId) && cart.moveNewOrderDraft({ kind: 'table', tableId })) {
      setViewingOrderId(null);
      setSelectedCheckId(null);
      setTab('menu');
      return true;
    }
    push({ message: t('Выберите свободный стол без другого черновика'), type: 'error', at: new Date().toISOString() });
    return false;
  }

  function switchOrderType(next: TerminalOrderType) {
    if (!canCreateDelivery || !canWork || editing || activeOrder || create.isPending) return;
    if (next === 'dine_in') {
      if (!deliveryCart) return;
      const previous = returnTable.current;
      if (previous && halls.some((hall) => hall.tables.some(({ id }) => id === previous)) && returnDraftToTable(previous)) return;
      setChoosingDineInTable(true);
      setTablePickerOpen(true);
      return;
    }
    if (!deliveryCart && !cart.moveNewOrderDraft({ kind: 'delivery' })) {
      push({ message: t('Сначала оформите текущий заказ вне зала'), type: 'error', at: new Date().toISOString() });
      return;
    }
    if (selectedTableId) returnTable.current = selectedTableId;
    setViewingOrderId(null);
    setTab('menu');
  }

  function selectOrderCart(order: Order) {
    setSelectedCheckId(order.id);
    if (orderType(order.source) !== 'dine_in') cart.select({ kind: 'delivery', orderId: order.id });
    else cart.selectTable(order.table.id);
  }

  // --- Редактирование заказа (Фаза 1: только пока кухня не приняла заказ) ---
  async function startEditOrder(order: Order) {
    const permission = waiterOrderPermission(order, 'edit', orderPolicies);
    if (!permission.allowed) { push({ message: permission.reason, type: 'error', at: new Date().toISOString() }); return; }
    const originalTarget = useCart.getState().target;
    const activeItems = order.items.filter((it) => it.status !== 'rejected' && it.status !== 'cancelled');
    let dishes: Dish[];
    const repeatModifiers = new Map<string, ReturnType<typeof currentModifiersForRepeat>>();
    try {
      dishes = await queryClient.fetchQuery({ ...posDishesQuery(order.orderSourceId, order.id), staleTime: 0 });
      const configurable = new Set(dishes.filter((dish) => dish.hasModifiers || dish.allowIngredientExclusions).map((dish) => dish.id));
      await Promise.all(activeItems.map(async (item) => {
        if (!item.dishId || (!configurable.has(item.dishId) && !item.modifierSelections?.length && !item.excludedIngredientIds?.length)) return;
        const configuration = await queryClient.fetchQuery(dishModifiersQuery(item.dishId, item.dishVariantId ?? undefined));
        repeatModifiers.set(item.id, currentModifiersForRepeat(configuration, item.modifierSelections ?? [], item.excludedIngredientIds ?? []));
      }));
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
      return;
    }
    if (useCart.getState().target !== originalTarget) return;
    if (order.items.some((it) => !['cancelled', 'rejected'].includes(it.status) && !dishes.some((dish) => dish.id === it.dishId))) {
      push({ message: 'В заказе есть удалённое из меню блюдо. Используйте отмену отдельной позиции или обратитесь к администратору.', type: 'error', at: new Date().toISOString() }); return;
    }
    setViewingOrderId(null);
    selectOrderCart(order);
    const dishById = new Map(dishes.map((d) => [d.id, d]));
    const lines = activeItems
      .map((it) => {
        const editPermission = waiterItemPermission(order, it, 'edit', orderPolicies);
        const cancelPermission = waiterItemPermission(order, it, 'cancel', orderPolicies);
        const recordedPrice = it.dishId && it.quantity > 0 ? {
          quantity: it.quantity, baseUnit: Number(it.priceSnapshot), finalAmount: Number(it.finalPrice), discountAmount: Number(it.discountAmount),
          configuration: cartLineKeyFromParts(it.dishId, it.dishVariantId, it.weightGrams, it),
        } : undefined;
        const origin = { ...repeatModifiers.get(it.id), excludedIngredientIds: it.excludedIngredientIds, excludedIngredientNames: it.excludedIngredientNames,
          orderItemId: it.id, lineId: `edit-${it.id}`, recordedPrice, guestNumber: it.guestNumber ?? undefined, editAllowed: editPermission.allowed, cancelAllowed: cancelPermission.allowed,
          restrictionReason: !editPermission.allowed ? editPermission.reason : !cancelPermission.allowed ? cancelPermission.reason : undefined };
        const dish = it.dishId ? dishById.get(it.dishId) : undefined;
        if (!dish) return null;
        // Сет — восстанавливаем линию с изменённым составом.
        if (dish.isSet && it.setComponents?.length) {
          // Ключ учитывает вариант: одно блюдо с разными вариантами — разные строки.
          const defKey = (dishId: string, variantName?: string | null) => `${dishId}|${variantName ?? ''}`;
          const defs = new Map(
            (dish.setComponents ?? []).map((sc) => [defKey(sc.dish.id, sc.dishVariant?.name), sc]),
          );
          const components = it.setComponents.map((sc) => {
            const def = defs.get(defKey(sc.originalDishId ?? '', sc.originalVariantNameSnapshot));
            const finalDish = sc.finalDishId ? dishById.get(sc.finalDishId) : undefined;
            const finalVariant = sc.finalVariantId
              ? finalDish?.variants.find((candidate) => candidate.id === sc.finalVariantId)
              : undefined;
            return {
              componentId: def?.id ?? sc.id,
              originalDishId: sc.originalDishId ?? '',
              originalVariantId: def?.dishVariant?.id,
              originalName: sc.originalVariantNameSnapshot
                ? `${sc.originalNameSnapshot} ${sc.originalVariantNameSnapshot}`
                : sc.originalNameSnapshot,
              originalPrice: def?.dishVariant?.price ?? def?.dish.price ?? '0',
              quantity: sc.quantity,
              removable: def?.removable ?? true,
              replaceable: def?.replaceable ?? true,
              action: sc.action,
              finalDishId: sc.finalDishId ?? undefined,
              finalVariantId: sc.finalVariantId ?? undefined,
              finalName: sc.finalNameSnapshot
                ? [sc.finalNameSnapshot, sc.finalVariantNameSnapshot].filter(Boolean).join(' ')
                : undefined,
              finalPrice: finalVariant?.price ?? finalDish?.price,
            };
          });
          return {
            ...origin,
            dish,
            comment: it.comment ?? undefined,
            quantity: it.quantity,
            takeaway: it.takeaway ?? undefined,
            lineId: `set-edit-${it.id}`,
            set: { components },
          } as CartLine;
        }
        const variant = it.dishVariantId
          ? dish.variants.find((candidate) => candidate.id === it.dishVariantId)
          : undefined;
        return {
          ...origin,
          dish,
          variant,
          weightGrams: it.weightGrams ?? undefined,
          quantity: it.quantity,
          comment: it.comment ?? undefined,
          takeaway: it.takeaway ?? undefined,
        } as CartLine;
      })
      .filter((l): l is CartLine => l !== null);
    cart.replaceLines(lines, order.comment ?? '', order.orderSourceId ?? null, order.id);
    setTab('menu');
    push({
      message: `${t('Редактирование')} ${displayOrderNumber(order.orderNumber)}`,
      type: 'info',
      at: new Date().toISOString(),
    });
  }

  async function saveEditOrder() {
    if (!editingOrderId) return;
    dropActions();
    try {
      await editOrder.mutateAsync({
        orderId: editingOrderId,
        reason: 'Изменение состава заказа',
        comment: cart.commentOpen ? cart.comment : '',
        lines: cart.lines,
      });
      cart.clear();
      cart.endEditing();
      push({ message: t('Изменения сохранены'), type: 'success', at: new Date().toISOString() });
      setTab('orders');
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function cancelEditing() {
    cart.clear();
    cart.endEditing();
    setTab('orders');
  }

  // Отмена заказа происходит не сразу: показываем блок отмены действия с таймером,
  // и официант может вернуть заказ, пока отмена не ушла на сервер.
  function confirmCancelOrder(reason: string) {
    if (!cancelTarget) return;
    if (pendingCancel) commitCancel(pendingCancel); // незавершённую предыдущую — фиксируем сразу
    setPendingCancel({ order: cancelTarget, reason, deadline: Date.now() + CANCEL_UNDO_SECONDS * 1000 });
    setCancelTarget(null);
    if (wideLayout) changeTab('orders');
  }

  /** «Назад» on the order screen of the cash desk: an unsaved edit is dropped, a draft of a new order stays with its table. */
  function leaveOrderScreen() {
    if (editing) {
      cart.clear();
      cart.endEditing();
    }
    setReplacementTarget(null);
    changeTab('orders');
  }

  function requestOrderCancellation(order: Order) {
    const permission = waiterOrderPermission(order, 'cancel', orderPolicies);
    if (!canOwnerOperation('cancelOrders') || (user?.role !== 'OWNER' && !permission.allowed)) {
      openAdministratorPrompt(order);
      return;
    }
    setCancelTarget(order);
  }

  function openAdministratorPrompt(order: Order, lines?: CancelLine[]) {
    setCancelTarget(null);
    itemCancellation.reset();
    setAdministratorCallTarget({ order, lines: lines?.length ? lines : undefined });
  }

  function closeAdministratorPrompt() {
    setAdministratorCallTarget(null);
  }

  async function callAdministrator() {
    if (!administratorCallTarget) return;
    try {
      await administratorCall.mutateAsync(administratorCallTarget.order.id);
      closeAdministratorPrompt();
      push({
        message: t('Администратор вызван'),
        type: 'success',
        at: new Date().toISOString(),
      });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function requestItemCancellation(lines: CancelLine[], reason: string) {
    if (!administratorCallTarget) return;
    const { order } = administratorCallTarget;
    try {
      for (const line of lines) await itemCancellation.mutateAsync({ orderId: order.id, itemId: line.item.id, reason, ...cancelledPart(line) });
      closeAdministratorPrompt();
      push({ message: t('Заявка на отмену отправлена'), type: 'success', at: new Date().toISOString() });
    } catch {
      // Ошибка остаётся в форме вместе с введённой причиной.
    }
  }

  function commitCancel(p: PendingCancel) {
    cancelOrder
      .mutateAsync({ orderId: p.order.id, reason: p.reason })
      .then(() => push({ message: t('Заказ отменён'), type: 'danger', at: new Date().toISOString() }))
      .catch((err) => showCancellationError(p.order, err));
  }

  function showCancellationError(order: Order, error: unknown) {
    if (isAxiosError(error) && error.response?.status === 403) {
      openAdministratorPrompt(order);
      return;
    }
    push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
  }

  function undoCancel() {
    setPendingCancel(null);
    push({ message: t('Отмена заказа отменена'), type: 'info', at: new Date().toISOString() });
  }

  function changeTab(next: Tab) {
    // The menu is for a table (or a delivery): with none picked it does not open, the tables stay.
    if (next === 'menu' && !menuHasTarget && !wideLayout) next = 'tables';
    setViewingOrderId(null);
    setCabinetOpen(false);
    setTab(next);
  }

  /** Оплаченный заказ: только просмотр и действия по блюдам, корзина и стол не трогаются. */
  function openClosedOrder(order: Order) {
    setViewingOrderId(order.id);
    setTab('orders');
  }

  function openExistingOrder(order: Order) {
    setViewingOrderId(order.id);
    selectOrderCart(order);
    setTab(order.requiresWaiterDecision ? 'orders' : 'cart');
  }

  async function claimQr(order: Order) {
    if (!canWork) {
      push({ message: t('Сначала начните смену в профиле.'), type: 'error', at: new Date().toISOString() });
      return;
    }
    try {
      const updated = await claimQrOrder.mutateAsync(order.id);
      cart.selectTable(updated.table.id);
      setViewingOrderId(updated.id);
      setTab('orders');
      push({
        message: `${t('QR-заказ взят')} · ${tableLabel(updated.table, t('Стол'))}`,
        type: 'success',
        at: new Date().toISOString(),
      });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function orderItemName(item: Order['items'][number]) {
    return item.dishVariantNameSnapshot
      ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
      : item.dishNameSnapshot;
  }

  async function replaceRejectedWithLine(line: CartLine) {
    if (!replacementTarget) return;
    try {
      const updated = await replaceRejectedItem.mutateAsync({
        orderId: replacementTarget.order.id,
        itemId: replacementTarget.item.id,
        line,
      });
      setReplacementTarget(null);
      setViewingOrderId(updated.id);
      selectOrderCart(updated);
      setTab('orders');
      push({
        message: `${orderItemName(replacementTarget.item)} заменено`,
        type: 'success',
        at: new Date().toISOString(),
      });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function addDishToCart(dish: Parameters<typeof cart.add>[0], variant?: DishVariant, weightGrams?: number, modifiers?: CartModifiers, quantity = 1) {
    if ((dish.hasModifiers || dish.allowIngredientExclusions) && !modifiers) { setModifierLine({ dish, variant, weightGrams, quantity: 1 }); return; }

    if (replacementTarget) {
      void replaceRejectedWithLine({ dish, variant, weightGrams, quantity: 1, ...modifiers });
      return;
    }

    const key = cartLineKeyFromParts(dish.id, variant?.id, weightGrams, modifiers);
    const nextQuantity = (menuLines.find((line) => cartLineKeyFromParts(line.dish.id, line.variant?.id, line.weightGrams, line) === key)?.quantity ?? 0) + quantity;
    pickCurrentGuest();
    cart.add(dish, variant, weightGrams, modifiers, quantity);
    // On the wide cash desk the order list beside the menu already shows the line.
    if (wideLayout) return;
    const name = cartLineName({ dish, variant, weightGrams, quantity: 1 });
    push({ message: `${name} ×${nextQuantity} добавлено`, type: 'info', at: new Date().toISOString(), durationMs: 1800 });
  }

  /** Sizes picked together in the menu: several of them and several portions of each. */
  function addVariantsToCart(dish: Dish, picks: VariantPick[]) {
    pickCurrentGuest();
    for (const { variant, quantity } of picks) cart.add(dish, variant, undefined, undefined, quantity);
    if (wideLayout) return;
    const names = picks.map(({ variant, quantity }) => `${variant.name} ×${quantity}`).join(', ');
    push({ message: `${dish.name} · ${names} добавлено`, type: 'info', at: new Date().toISOString(), durationMs: 1800 });
  }

  function addSetToCart(set: Parameters<typeof cart.addSet>[0], components: Parameters<typeof cart.addSet>[1], modifiers?: CartModifiers) {
    if ((set.hasModifiers || set.allowIngredientExclusions) && !modifiers) { setModifierLine({ dish: set, quantity: 1, set: { components } }); return; }
    if (replacementTarget) {
      void replaceRejectedWithLine({
        dish: set,
        quantity: 1,
        lineId: `set-replacement-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        set: { components }, ...modifiers,
      });
      return;
    }
    pickCurrentGuest();
    cart.addSet(set, components, modifiers);
    push({ message: `${set.name} добавлен`, type: 'info', at: new Date().toISOString(), durationMs: 1800 });
  }

  /** The lock button: always the PIN screen. The plain exit is offered only when the register cannot be locked. */
  async function lockRegister() {
    try {
      if (await lockTerminal(true)) return;
    } catch {
      // Offline, or a server without PIN entry yet: the plain exit still works.
    }
    setLockOpen(true);
  }

  async function goToPayment(order: Order, splitMode?: AmountSplitMode) {
    if (!canTakePayment) return;
    if (foreignCashShift) {
      setForeignShiftOpen(true);
      return;
    }
    if (order.status === 'waiting_payment') {
      setPaymentSplitMode(splitMode);
      setPaymentOrder(order);
      return;
    }

    try {
      const updated = await toPayment.mutateAsync(order.id);
      setPaymentSplitMode(splitMode);
      setPaymentOrder(updated);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function showSplitOrder(order: Order) {
    setPaymentOrder(null);
    setSplitOrder(order);
    setViewingOrderId(order.id);
  }

  function showNewCheck(source: Order, next: Order) {
    setSplitOrder(null);
    selectOrderCart(source);
    setViewingOrderId(source.id);
    setTab('cart');
    push({ message: `${t('Создан чек')} ${displayOrderNumber(next.orderNumber)}`, type: 'success', at: new Date().toISOString() });
  }

  function finishMoveItems({ sourceOrder, targetOrder }: { sourceOrder: Order; targetOrder: Order }) {
    setMoveItems(null);
    const label = targetOrder.table.name ? `«${targetOrder.table.name}»` : `№${targetOrder.table.number}`;
    // Весь заказ ушёл со стола: открываем стол, на котором он теперь.
    const whole = sourceOrder.id === targetOrder.id || sourceOrder.status === 'cancelled';
    if (whole) {
      cart.selectTable(targetOrder.table.id);
      setViewingOrderId(null);
    }
    push({ message: `${t(whole ? 'Заказ перенесён на стол' : 'Блюда перенесены на стол')} ${label}`, type: 'success', at: new Date().toISOString() });
  }

  function finishPayment(order: Order) {
    setPaymentOrder(null);
    const remaining = orders.find((candidate) => candidate.id !== order.id && checkFamily(candidate) === checkFamily(order));
    if (remaining) selectOrderCart(remaining);
    setViewingOrderId(remaining?.id ?? null);
    setTab(remaining ? 'cart' : 'tables');
    setBoardView('orders');
  }

  // Кто не печатает сам, отправляет заявку на кассу и видит её статус.
  async function requestOrderReceipt(order: Order, type: ReceiptPrintType) {
    if (canPrintReceipts) {
      const printWindow = window.open('', '_blank', 'width=380,height=640');
      if (!printWindow) {
        push({ message: t('Разрешите всплывающие окна и повторите печать.'), type: 'error', at: new Date().toISOString() });
        return;
      }
      setPrintingReceipt(true);
      try {
        await printOrderReceipt(order.id, printWindow, { preliminary: type === 'preliminary' });
      } catch (error) {
        printWindow.close();
        push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
      } finally {
        setPrintingReceipt(false);
      }
      return;
    }
    if (!canRequestPrint) return;
    try {
      const [request, receipt] = await Promise.all([
        createPrintRequest.mutateAsync({ orderId: order.id, type }),
        fetchReceipt(order.id),
      ]);
      beginPrint(request, receipt);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function continueAfterPartialRejection(order: Order) {
    try {
      await resolvePartialRejection.mutateAsync(order.id);
      push({ message: t('Заказ продолжен без отказанного блюда'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function replaceRejectedFromOrder(order: Order, item: Order['items'][number]) {
    setReplacementTarget({ order, item });
    setViewingOrderId(null);
    selectOrderCart(order);
    setTab('menu');
    push({
      message: `${t('Выберите блюдо на замену')}: ${orderItemName(item)}`,
      type: 'info',
      at: new Date().toISOString(),
    });
  }

  async function removeRejectedFromOrder(order: Order, item: Order['items'][number]) {
    try {
      const updated = await removeRejectedItem.mutateAsync({ orderId: order.id, itemId: item.id });
      setViewingOrderId(updated.id);
      selectOrderCart(updated);
      setTab('orders');
      push({ message: `${orderItemName(item)} убрано из заказа`, type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function cancelItemsFromOrder(order: Order, lines: CancelLine[], reason: string) {
    let updated: Order | undefined;
    const done: CancelLine[] = [];
    for (const line of lines) {
      try {
        updated = await cancelReadyItem.mutateAsync({ orderId: order.id, itemId: line.item.id, reason, ...cancelledPart(line) });
        done.push(line);
      } catch (err) {
        if (isAxiosError(err) && err.response?.status === 403) openAdministratorPrompt(order, lines.slice(done.length));
        else showCancellationError(order, err);
        break;
      }
    }
    if (!updated) return;
    setViewingOrderId(updated.id);
    selectOrderCart(updated);
    setTab('orders');
    const [{ item, quantity }] = done;
    const message = done.length === 1 ? quantity < item.quantity
      ? `${orderItemName(item)}: ${portionsText(t('отменено {count} из {total}'), done[0])}` : `${orderItemName(item)} отменено` : `${t('Отменено блюд')}: ${done.length}`;
    push({ message, type: 'danger', at: new Date().toISOString() });
  }

  function itemsLabel(items: Order['items']) {
    return items.length === 1 ? orderItemName(items[0]) : `${t('Блюд')}: ${items.length}`;
  }

  async function updateItemsServiceFromOrder(order: Order, items: Order['items'], patch: ItemServicePatch, undoable = !wideLayout) {
    try {
      await updateItemsService.mutateAsync({ orderId: order.id, itemIds: items.map((item) => item.id), ...patch });
      const message = patch.packed !== undefined
        ? `${itemsLabel(items)}: ${t(patch.packed ? 'упаковано' : 'упаковка снята')}`
        : `${itemsLabel(items)}: ${t(patch.takeaway ? 'с собой' : 'в заведении')}`;
      const { takeaway } = patch;
      push({ message, type: 'success', at: new Date().toISOString(),
        action: undoable && takeaway !== undefined ? { label: 'Вернуть',
          run: () => void updateItemsServiceFromOrder(order, items, { takeaway: !takeaway }, false) } : undefined });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function requestItemStatusFromOrder(order: Order, items: Order['items'], takeaway: boolean) {
    try {
      await requestItemStatus.mutateAsync({ orderId: order.id, itemIds: items.map((item) => item.id), takeaway });
      push({ message: `${itemsLabel(items)}: ${t('заявка на смену статуса отправлена')}`, type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function cancelAfterPartialRejection(order: Order) {
    if (!canOwnerOperation('cancelOrders') || (user?.role !== 'OWNER' && !waiterOrderPermission(order, 'cancel', orderPolicies).allowed)) {
      openAdministratorPrompt(order);
      return;
    }
    try {
      await cancelOrder.mutateAsync({
        orderId: order.id,
        reason: 'Клиент отменил заказ после частичного отказа кухни',
      });
      cart.clear();
      setViewingOrderId(null);
      setTab('tables');
      push({ message: t('Заказ отменён'), type: 'danger', at: new Date().toISOString() });
    } catch (err) {
      showCancellationError(order, err);
    }
  }

  async function submitCart() {
    // Items of an existing order are changed only through the edit; they are never sent as new lines.
    const lines = cart.lines.filter((line) => !line.orderItemId);
    if (!canUseMenu || sourceConflict || !lines.length || create.isPending || addItems.isPending) return;
    if (!canWork) {
      push({ message: t('Сначала начните смену в профиле.'), type: 'error', at: new Date().toISOString() });
      return;
    }
    dropActions();
    const destination = newDelivery ? { delivery: { type: 'delivery' as const } }
      : selectedTable ? { tableId: selectedTable.id } : null;
    try {
      if (activeOrder) {
        await addItems.mutateAsync({
          orderId: activeOrder.id,
          idempotencyKey: addItemsIdemKey,
          lines,
        });
        cart.clear();
        setAddItemsIdemKey(clientId());
        push({
          message: cartOnlyNone ? t('Позиции добавлены в заказ') : t('Заказ отправлен на кухню'),
          type: 'info',
          at: new Date().toISOString(),
        });
        setTab('cart');
      } else if (destination) {
        await create.mutateAsync({
          ...destination,
          orderSourceId: cart.orderSourceId ?? undefined,
          comment: newDelivery || cart.commentOpen ? cart.comment : '',
          idempotencyKey: newDelivery ? deliveryIdemKey : idemKey,
          lines,
        });
        cart.clear();
        if (newDelivery) {
          cart.select(null);
          setDeliveryIdemKey(clientId());
        } else {
          setIdemKey(clientId());
        }
        push({
          message: newDelivery ? t('Заказ создан') : cartOnlyNone ? t('Заказ создан') : t('Заказ отправлен на кухню'),
          type: 'success',
          at: new Date().toISOString(),
        });
        setTab('orders');
        setBoardView('orders');
      }
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function runAction(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (err) {
      if (err instanceof ActionCancelled) return;
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  /** Ещё раз напечатать бегунок: первый потеряли или он не вышел. */
  async function repeatOrderTickets(order: Order) {
    try {
      await repeatTickets.mutateAsync(order.id);
      push({ message: t('Бегунок отправлен на печать'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  // --- Действия со столом ---
  async function doCloseTable() {
    if (!selectedTable) return;
    try {
      await closeTable.mutateAsync(selectedTable.id);
      push({ message: t('Стол успешно закрыт'), type: 'success', at: new Date().toISOString() });
      setTableModal(null);
      // A closed table is no longer the one being served: the menu does not open for it.
      if (useCart.getState().target?.kind === 'table') cart.select(null);
      setViewingOrderId(null);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function doMoveTable(targetTableId: string) {
    if (!selectedTable) return;
    try {
      const updated = await moveTable.mutateAsync({ tableId: selectedTable.id, targetTableId });
      cart.selectTable(targetTableId);
      setViewingOrderId(null);
      push({ message: `${t('Заказ перенесён на стол')} ${updated.table.name ? `«${updated.table.name}»` : `№${updated.table.number}`}`, type: 'success', at: new Date().toISOString() });
      setTableModal(null);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  async function doTransferTable(waiter: AvailableWaiter) {
    if (!selectedTable) return;
    try {
      await transferTable.mutateAsync({ tableId: selectedTable.id, waiterId: waiter.id });
      push({ message: `${t('Стол передан официанту')} ${waiter.name}`, type: 'success', at: new Date().toISOString() });
      setTableModal(null);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  /** «⋯» of the order on a phone: what is done with the whole of it, without going back to the tables or the list. */
  function phoneOrderActions(order: Order): SheetAction[] {
    if (order.source === 'qr' && !order.waiter) return [];
    const icon = { className: 'size-5', 'aria-hidden': true } as const;
    const printing = createPrintRequest.isPending || printingReceipt ? 'Печатаем…' : undefined;
    if (order.status === 'paid') return canPrintReceipts || canRequestPrint ? [{ label: 'Печать чека', icon: <IconPrinter {...icon} />,
      blocked: printing, onSelect: () => void requestOrderReceipt(order, 'receipt') }] : [];
    if (['cancelled', 'rejected'].includes(order.status)) return [];
    const actions: SheetAction[] = [];
    // The client ordered an Atlas order in Atlas: its dishes are changed there.
    if (!isAtlasOrder(order)) {
      const permission = waiterOrderPermission(order, 'edit', orderPolicies);
      actions.push({ label: 'Изменить состав', icon: <IconEdit {...icon} />, blocked: permission.allowed ? undefined : permission.reason,
        onSelect: () => void startEditOrder(order) });
    }
    if (selectedTable && canWork && orderType(order.source) === 'dine_in' && order.table.id === selectedTable.id) actions.push(
      { label: 'Пересадить за другой стол', icon: <IconTables {...icon} />, onSelect: () => setTableModal('move') },
      { label: 'Передать другому официанту', icon: <IconUsers {...icon} />, onSelect: () => setTableModal('transfer') },
    );
    if (hasTickets(order, stationsQ.data)) actions.push({ label: 'Повторить бегунок', icon: <IconPrinter {...icon} />,
      blocked: repeatTickets.isPending ? 'Печатаем…' : undefined, onSelect: () => void repeatOrderTickets(order) });
    if (order.items.some((item) => !['cancelled', 'rejected'].includes(item.status))) {
      actions.push({ label: 'Отменить заказ', icon: <IconX {...icon} />, danger: true, onSelect: () => requestOrderCancellation(order) });
    }
    return actions;
  }

  // --- Панели ---
  const tablesPanel = (
    <Panel title={null}>
      <TablesGrid fitScreen halls={halls} selectedTableId={selectedTableId} onSelect={selectTable} useMap={settings.data?.useFloorPlan}
        trailingAction={canCreateDelivery && (
          <button type="button" className="shrink-0 rounded-lg border border-border bg-white px-3.5 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-background disabled:opacity-50 md:hidden"
            disabled={!canWork || create.isPending} onClick={startDelivery}>
            {t('Доставка')}
          </button>
        )} />
    </Panel>
  );

  const currentOrderType = deliveryCart ? (activeOrder ? orderType(activeOrder.source) : 'delivery') : 'dine_in';
  const typeControl = canCreateDelivery && !activeOrder && !editing
    ? <OrderTypeSelect value={newDelivery ? 'delivery' : 'dine_in'} disabled={!canWork || create.isPending} onChange={switchOrderType} />
    : undefined;
  const deliveryChip = deliveryCart && (
    <span className="shrink-0 rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{t(orderTypeLabel(currentOrderType))}</span>
  );

  const sourceChoices = sourcesQ.data ?? [];
  const sourceControl = sourceConflict ? (
    <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
      <span>{t('У черновика и открытого заказа разные источники.')}</span>
      <button type="button" className="text-primary" onClick={cart.clear}>{t('Очистить черновик')}</button>
    </div>
  ) : menuOrder?.orderSourceNameSnapshot ? (
    <div className="px-3 py-2 text-sm text-text-secondary">{t('Источник заказа')} · {menuOrder.orderSourceNameSnapshot}</div>
  ) : !menuOrder && canUseMenu && (sourceChoices.length > 0 || cart.orderSourceId) ? (
    <div className="shrink-0 px-3 py-2">
      <label className="flex items-center gap-3 text-sm">
        <span className="text-text-secondary">{t('Источник заказа')}</span>
        <select className="input h-9 min-w-0 flex-1 rounded-lg text-sm" value={cart.orderSourceId ?? ''} disabled={!!cart.lines.length || create.isPending}
          onChange={(event) => cart.setOrderSource(event.target.value || null)}>
          <option value="">{t('Без источника')}</option>
          {cart.orderSourceId && !sourceChoices.some((option) => option.id === cart.orderSourceId) &&
            <option value={cart.orderSourceId}>{t('Выбранный источник')}</option>}
          {sourceChoices.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </label>
      {!!cart.lines.length && <p className="mt-1 text-xs text-text-muted">{t('Источник можно выбрать, пока заказ пуст.')}</p>}
    </div>
  ) : null;

  // Мобильный экран меню: без заголовка, выбор стола в строке поиска.
  const mobileMenuNode = (
    <section className="flex h-full flex-col bg-white px-2 py-2">
      {sourceControl}
      <DishMenu
        key={`${menuOrder?.id ?? ''}:${menuSource ?? ''}`}
        categories={categoriesQ.data ?? []}
        dishes={dishesQ.data ?? []}
        quantities={cartQuantities}
        lineCounts={cartLineCounts}
        onAdd={addDishToCart}
        onAddVariants={replacementTarget ? undefined : addVariantsToCart}
        onAddSet={addSetToCart}
        onDec={(d) => decDishFromMenu(d.id)}
        disabled={!canUseMenu || sourceConflict}
        guestSlot={phoneGuests && <GuestStrip guests={phoneGuests} lines={cart.lines} disabled={!canUseMenu || sourceConflict} />}
        tableSlot={
          selectedTable ? (
            <TableSelectButton table={selectedTable} hallName={selectedHallName} onClick={() => setTablePickerOpen(true)} />
          ) : deliveryChip
        }
      />
    </section>
  );

  const orderPanel = displayedOrder && (
        <OrderPanel
          key={displayedOrder.id}
          order={displayedOrder}
          submitting={actionPending}
          preliminaryPending={createPrintRequest.isPending || printingReceipt}
          claimPending={claimQrOrder.isPending}
          onClaimQr={() => claimQr(displayedOrder)}
          onPickedUp={() => runAction(() => pickedUp.mutateAsync(displayedOrder.id))}
          onServed={() => runAction(() => (isAtlasOrder(displayedOrder) ? atlasComplete : served).mutateAsync(displayedOrder.id))}
          onTicketsReady={() => runAction(() => ticketsReady.mutateAsync(displayedOrder.id))}
          // A delivery-app order is paid there (online or to the courier): the till takes no payment for it.
          onToPayment={canTakePayment && !externalPaymentLabel(displayedOrder) ? () => goToPayment(displayedOrder) : undefined}
          onCourierPaid={canTakePayment && courierMayPay(displayedOrder) ? () => runAction(() => atlasCourierPaid.mutateAsync(displayedOrder.id)) : undefined}
          onHandover={canWork && awaitsAtlasCourier(displayedOrder) ? openHandover : undefined}
          // On the wide cash desk the bill is the tile in the bottom row.
          onPreliminaryReceipt={!wideLayout && (canPrintReceipts || canRequestPrint) ? () => requestOrderReceipt(displayedOrder, 'preliminary') : undefined}
          onContinueAfterRejection={() => continueAfterPartialRejection(displayedOrder)}
          onReplaceRejectedItem={(item) => replaceRejectedFromOrder(displayedOrder, item)}
          onRemoveRejectedItem={(item) => removeRejectedFromOrder(displayedOrder, item)}
          onCancelItems={(lines, reason) => void cancelItemsFromOrder(displayedOrder, lines, reason)}
          cancellationDeniedOpen={!!administratorCallTarget}
          onInsufficientPermissions={(lines) => openAdministratorPrompt(displayedOrder, lines)}
          onCancelOrder={() => cancelAfterPartialRejection(displayedOrder)}
          splitModes={externalPaymentLabel(displayedOrder) ? [] : splitModes}
          onSplitOrder={(mode) => mode === 'items' ? showSplitOrder(displayedOrder) : void goToPayment(displayedOrder, mode)}
          onUpdateItemsService={(items, patch) => void updateItemsServiceFromOrder(displayedOrder, items, patch)}
          onRequestItemStatus={(items, takeaway) => void requestItemStatusFromOrder(displayedOrder, items, takeaway)}
          onMoveItems={canWork ? (items) => setMoveItems({ order: displayedOrder, itemIds: items.map((item) => item.id) }) : undefined}
          moreActions={wideLayout ? undefined : phoneOrderActions(displayedOrder)}
          relatedChecks={relatedChecks}
          onSelectCheck={(id) => { setSelectedCheckId(id); setViewingOrderId(id); }}
        />
  );

  const rightPanel = (
    <Panel title={null}>
      {!canUseMenu && !displayedOrder && !canCreateDelivery ? (
        <div className="flex h-full items-center justify-center px-6 text-center text-sm text-text-muted">
          {t('Выберите стол, чтобы открыть заказ')}
        </div>
      ) : displayedOrder && !showCart ? orderPanel : (
        <CartPanel
          table={selectedTable}
          delivery={!!deliveryCart}
          typeLabel={t(orderTypeLabel(currentOrderType))}
          typeControl={typeControl}
          roundTotal={roundCart}
          hallName={selectedHallName}
          mode={editing ? 'edit' : activeOrder ? 'add' : 'create'}
          orderNumber={activeOrder?.orderNumber}
          submitting={create.isPending || addItems.isPending || editOrder.isPending}
          canSubmit={canWork && !sourceConflict}
          sendLabel={cartSendLabel}
          onSubmit={() => void (editing ? saveEditOrder() : submitCart())}
          onCancelEdit={cancelEditing}
          guests={phoneGuests}
          onBlockedSubmit={() =>
            push({ message: t(sourceConflict ? 'Очистите черновик, чтобы добавить позиции в открытый заказ.' : 'Сначала начните смену в профиле.'), type: 'error', at: new Date().toISOString() })
          }
        />
      )}
    </Panel>
  );

  const canViewAllOrders = canAction('viewAllOrders');
  const showRegister = canViewAllOrders && showAllOrders;
  const ordersHeading = t(showRegister ? 'Все заказы' : 'Активные заказы');
  const registerPanel = <div data-orders-scroll className="orders-workspace min-h-0 flex-1 overflow-auto">
    <OrdersPage scope="terminal" />
  </div>;

  const ordersActions = (
    <div className="flex flex-wrap items-center gap-2">
      {canViewAllOrders && <button type="button" className="btn-secondary btn-md"
        onClick={() => setShowAllOrders(!showRegister)}>{t(showRegister ? 'Мои активные' : 'Все заказы')}</button>}
    </div>
  );

  const beginShift = () => runAction(async () => {
    const started = await startShift.mutateAsync();
    if (!started) await shiftRequest.refetch();
    push({ message: started ? t('Смена начата') : 'Запрос на начало смены отправлен', type: 'success', at: new Date().toISOString() });
  });
  const finishShift = () => runAction(async () => {
    const ended = await endShift.mutateAsync();
    setShiftSummary(ended);
  });

  const profilePanel = (
    <WaiterProfile
      shift={activeShift}
      trackShift={trackShift}
      shiftLoading={currentShiftQ.isFetching}
      shiftPending={shiftPending}
      shiftRequest={shiftRequest.data?.status}
      onStartShift={beginShift}
      onEndShift={finishShift}
      pushStatus={pushNotifications.status}
      onEnablePush={pushNotifications.enable}
      onOpenCabinet={() => setCabinetOpen(true)}
    />
  );

  // Личный кабинет официанта — отдельный экран поверх вкладки «Профиль».
  const cabinetNode = (
    <WaiterCabinet onBack={() => setCabinetOpen(false)} />
  );

  const submitting = create.isPending || addItems.isPending || editOrder.isPending;
  const shiftGate = (
    <ShiftRequiredScreen onBusyChange={setShiftBusy} request={shiftRequest.data?.status} startShift={async () => {
      const started = await startShift.mutateAsync();
      if (!started) await shiftRequest.refetch();
      return started;
    }} />
  );

  // --- Касса: планшет и компьютер ---
  /** «Архив чеков» of the till: the checks of everyone, or of the employee asked for. */
  function openPosArchive(person: ArchivePerson | null = archivePerson) {
    setArchivePerson(person);
    setBoardView('archive');
    setShowAllOrders(false);
    changeTab('orders');
  }

  function posScreen() {
    if (tab === 'profile' && !waiterRole && user) {
      const takesPayments = canViewAllOrders && canTakePayment;
      return <PosProfile
        shift={activeShift}
        trackShift={trackShift}
        shiftBusy={currentShiftQ.isFetching || shiftPending}
        shiftRequest={shiftRequest.data?.status}
        onStartShift={beginShift}
        onEndShift={finishShift}
        pushStatus={pushNotifications.status}
        onEnablePush={pushNotifications.enable}
        takesPayments={takesPayments}
        onBack={() => changeTab('orders')}
        onChecks={() => openPosArchive(canViewAllOrders ? { kind: takesPayments ? 'cashier' : 'waiter', id: user.id, name: user.name } : null)}
      />;
    }
    if (tab === 'profile') {
      return (
        <PosPage title={t('Профиль')} onBack={() => cabinetOpen ? setCabinetOpen(false) : changeTab('orders')}>
          <div className="pos-profile mx-auto w-full max-w-2xl">{cabinetOpen ? cabinetNode : profilePanel}</div>
        </PosPage>
      );
    }
    if (posOrderOpen && moveItems) {
      return <PosMoveItems order={orders.find((order) => order.id === moveItems.order.id) ?? moveItems.order}
        initialItemIds={moveItems.itemIds} halls={halls} ordersByTable={ordersByTable}
        onClose={() => setMoveItems(null)} onMoved={finishMoveItems} />;
    }
    if (posOrderOpen && selectedTable && (tableModal === 'move' || tableModal === 'transfer')) {
      const hallName = halls.find(({ id }) => id === selectedTable.hallId)?.name;
      return tableModal === 'move'
        ? <PosMoveTable table={selectedTable} hallName={hallName} order={activeOrder} halls={halls} viewerId={tableViewerId}
          ordersByTable={ordersByTable} busy={moveTable.isPending} onConfirm={doMoveTable} onClose={() => setTableModal(null)} />
        : <PosTransferTable table={selectedTable} hallName={hallName} order={activeOrder} waiters={availableWaitersQ.data ?? []}
          loading={availableWaitersQ.isLoading} excludeWaiterId={displayedOrder?.waiter?.id ?? user?.id ?? null}
          busy={transferTable.isPending} onConfirm={doTransferTable} onClose={() => setTableModal(null)} />;
    }
    if (posOrderOpen) return posOrderScreen();
    if (tab === 'orders' && showRegister && !showShiftGate) {
      return <PosPage title={t('Все заказы')} onBack={() => setShowAllOrders(false)}>{registerPanel}</PosPage>;
    }
    if (boardView === 'archive') {
      return <PosArchive
        person={archivePerson}
        onPerson={setArchivePerson}
        everyone={canViewAllOrders}
        canWork={canWork}
        onView={setBoardView}
        onPrint={canPrintReceipts || canRequestPrint ? (order, type) => void requestOrderReceipt(order, type) : undefined}
        printing={printingReceipt || createPrintRequest.isPending}
        functionsOpen={functionsOpen}
        onFunctions={() => setFunctionsOpen(true)}
        onLock={() => void lockRegister()}
      />;
    }
    const cashShiftClosed = cashShiftAccess.canView && cashShiftQ.data?.enabled && !cashShiftQ.data.current;
    return (
      <PosBoard
        view={boardView}
        onView={setBoardView}
        orders={orders}
        lastClosed={lastClosed}
        halls={halls}
        ordersByTable={ordersByTable}
        selectedTableId={selectedTableId}
        useMap={settings.data?.useFloorPlan}
        // Whoever sees every order sees every table at its real stage, not merely as taken.
        tableViewerId={canViewAllOrders ? null : tableViewerId}
        attentionCount={ordersAttentionCount}
        canWork={canWork}
        onOpenOrder={openExistingOrder}
        onClaimQr={claimQr}
        onOpenClosed={openClosedOrder}
        onSelectTable={selectTable}
        onQuickCheck={canCreateDelivery ? startDelivery : undefined}
        onHandover={canWork && orders.some(awaitsAtlasCourier) ? openHandover : undefined}
        functionsOpen={functionsOpen}
        onFunctions={() => setFunctionsOpen(true)}
        onLock={() => void lockRegister()}
        gate={showShiftGate ? shiftGate : undefined}
        banner={!showShiftGate && (cashShiftClosed ? (
          <div className="pos-notice" role="status">
            <span>{t('Кассовая смена не открыта')}</span>
            {cashShiftAccess.canManage && <button type="button" onClick={() => setCashShiftEditor('open')}>{t('Открыть кассовую смену')}</button>}
          </div>
        ) : foreignCashShift && (
          <div className="pos-notice" role="status">
            <span>{t('Открыта кассовая смена другого кассира')}{foreignCashShift.openedByName ? ': ' + foreignCashShift.openedByName : ''}</span>
            <button type="button" onClick={() => setCashShiftEditor('close')}>{t('Закрыть кассовую смену')}</button>
          </div>
        ))}
      />
    );
  }

  function posOrderScreen() {
    const order = displayedOrder;
    const closed = !!order && ['paid', 'cancelled'].includes(order.status);
    // A viewed order that is not the one the draft belongs to (the last closed one) is read-only.
    const ownsDraft = !viewingOrder || viewingOrder.id === activeOrder?.id;
    const menuEnabled = canUseMenu && !sourceConflict && ownsDraft && !closed;
    const dineIn = order ? orderType(order.source) === 'dine_in' : !deliveryCart;
    const table = order ? order.table : selectedTable;
    const hallName = order ? order.table.hall?.name : selectedHallName;
    const typeLabel = t(orderTypeLabel(order ? orderType(order.source) : currentOrderType));
    const sourceName = menuOrder?.orderSourceNameSnapshot
      ?? sourceChoices.find(({ id }) => id === cart.orderSourceId)?.name;
    const facts = [
      dineIn && table ? `${t('Стол')}: ${table.name || table.number}` : typeLabel,
      dineIn ? hallName : undefined,
      order?.waiter?.name ?? (order ? undefined : user?.name),
      order ? t(ORDER_STATUS[order.status].label) : undefined,
      sourceName,
    ].filter((fact): fact is string => !!fact);
    const paidOutside = order ? externalPaymentLabel(order) : null;
    const payable = !!order && !paidOutside && ownsDraft && canTakePayment && (order.status === 'waiting_payment' || (order.status === 'served'
      && order.items.every((item) => ['served', 'cancelled', 'rejected'].includes(item.status))));
    const allTakeaway = cart.lines.length > 0 && cart.lines.every((line) => line.takeaway);
    const draftLocked = cart.lines.some((line) => line.editAllowed === false || line.cancelAllowed === false);

    const actions: PosAction[] = [];
    if (editing) actions.push({ key: 'cancel-edit', label: 'Отменить изменения', onClick: cancelEditing });
    if (order && !editing && !closed && ownsDraft) {
      const printable = ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'picked_up', 'partially_rejected', 'served', 'waiting_payment']
        .includes(order.status) && !order.requiresWaiterDecision && !(order.source === 'qr' && !order.waiter);
      if (printable && (canPrintReceipts || canRequestPrint)) {
        actions.push({ key: 'precheck', label: 'Счёт', disabled: createPrintRequest.isPending || printingReceipt,
          onClick: () => void requestOrderReceipt(order, 'preliminary') });
      }
      if (!isAtlasOrder(order)) actions.push({ key: 'edit', label: 'Изменить заказ', onClick: () => void startEditOrder(order) });
      if (hasTickets(order, stationsQ.data)) {
        actions.push({ key: 'tickets', label: 'Повторить бегунок', disabled: repeatTickets.isPending, onClick: () => void repeatOrderTickets(order) });
      }
    }
    // A paid order: the bill and the receipt can be printed again (the server decides which orders still allow it).
    if (order?.status === 'paid' && !editing && (canPrintReceipts || canRequestPrint)) {
      const busy = createPrintRequest.isPending || printingReceipt;
      // A plain waiter asks the administrator only for the check of a paid order, not for its bill.
      if (canPrintReceipts || canViewAllOrders) {
        actions.push({ key: 'print-bill', label: 'Печать счёта', disabled: busy, onClick: () => void requestOrderReceipt(order, 'preliminary') });
      }
      actions.push({ key: 'print-receipt', label: 'Печать чека', disabled: busy, onClick: () => void requestOrderReceipt(order, 'receipt') });
    }
    if (menuEnabled && !menuOrder && (sourceChoices.length > 0 || cart.orderSourceId)) {
      actions.push({ key: 'source', label: 'Источник заказа', disabled: cart.lines.length > 0 || create.isPending,
        onClick: () => setSourcePickerOpen(true) });
    }
    if (menuEnabled && dineIn && cart.lines.length > 0) {
      actions.push({ key: 'takeaway', label: 'Всё с собой', active: allTakeaway, onClick: () => cart.setAllTakeaway(!allTakeaway) });
    }
    if (selectedTable && ownsDraft && !editing) {
      actions.push(
        { key: 'move', label: 'Пересадить', onClick: () => setTableModal('move') },
        { key: 'transfer', label: 'Передать стол', onClick: () => setTableModal('transfer') },
        { key: 'close', label: 'Закрыть стол', onClick: () => setTableModal('close') },
      );
    }
    if (order && !editing && !closed && ownsDraft) {
      actions.push({ key: 'cancel', label: 'Отменить заказ', onClick: () => requestOrderCancellation(order) });
    }
    if (cart.lines.length > 0 && !editing && ownsDraft) {
      actions.push({ key: 'clear', label: 'Очистить черновик', disabled: draftLocked, onClick: cart.clear });
    }

    const notice = replacementTarget ? (
      <div className="pos-notice" role="status">
        <span>{t('Выберите блюдо на замену')}: {orderItemName(replacementTarget.item)}</span>
        <button type="button" onClick={() => setReplacementTarget(null)}>{t('Отмена')}</button>
      </div>
    ) : sourceConflict ? (
      <div className="pos-notice" role="status">
        <span>{t('У черновика и открытого заказа разные источники.')}</span>
        <button type="button" onClick={cart.clear}>{t('Очистить черновик')}</button>
      </div>
    ) : null;

    return (
      <PosOrder
        key={order?.id ?? (deliveryCart ? 'delivery' : selectedTableId ?? 'none')}
        title={editing ? t('Редактировать заказ') : order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : t('Новый заказ')}
        facts={facts}
        time={order ? timeHM(order.createdAt) : undefined}
        backLabel={editing ? 'Отмена' : 'Назад'}
        onBack={leaveOrderScreen}
        attentionCount={ordersAttentionCount}
        onAttention={() => { leaveOrderScreen(); setBoardView('orders'); }}
        typeLabel={typeLabel}
        onType={canCreateDelivery && !activeOrder && !editing && !viewingOrder && canWork && !create.isPending
          ? () => switchOrderType(newDelivery ? 'dine_in' : 'delivery') : undefined}
        order={order}
        details={orderPanel ? (pos) => cloneElement(orderPanel, { pos }) : undefined}
        editing={editing && ownsDraft}
        replacing={!!replacementTarget}
        roundTotal={roundCart}
        delivery={!dineIn}
        menuEnabled={menuEnabled}
        categories={categoriesQ.data ?? []}
        dishes={dishesQ.data ?? []}
        quantities={ownsDraft ? cartQuantities : {}}
        onAdd={addDishToCart}
        onAddVariants={replacementTarget ? undefined : addVariantsToCart}
        onAddSet={addSetToCart}
        actions={actions}
        saveLabel={cartSubmitLabel}
        saving={submitting}
        canSave={canWork && !sourceConflict}
        onSave={() => void (editing ? saveEditOrder() : submitCart())}
        onBlockedSave={() => push({ message: t(sourceConflict ? 'Очистите черновик, чтобы добавить позиции в открытый заказ.'
          : 'Сначала начните смену в профиле.'), type: 'error', at: new Date().toISOString() })}
        onPay={payable ? () => void goToPayment(order) : undefined}
        onCourierPaid={order && canTakePayment && ownsDraft && courierMayPay(order) && !atlasCourierPaid.isPending
          ? () => void runAction(() => atlasCourierPaid.mutateAsync(order.id)) : undefined}
        onHandover={order && canWork && awaitsAtlasCourier(order) ? openHandover : undefined}
        paidOutside={paidOutside && order?.status !== 'cancelled' && order?.status !== 'rejected' ? paidOutside : undefined}
        checks={relatedChecks}
        onSelectCheck={(id) => { setSelectedCheckId(id); setViewingOrderId(id); }}
        notice={notice}
        guestMode={guestMode && dineIn}
      />
    );
  }

  return (
    <div className={`flex h-full flex-col ${wideLayout ? 'bg-black' : 'bg-background'}`}>
      {/* Шапка */}
      {wideLayout ? <OfflineBanner inFlow /> : <div className="relative shrink-0">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-white py-2 pl-2 pr-4 sm:pl-4 xl:flex-nowrap xl:gap-4">
        <div className="flex items-center gap-2">
          <BrandLogo />
        </div>
        <div className="flex items-center gap-3">
          {!waiterRole && <TerminalFunctionsButton open={functionsOpen} onOpen={() => setFunctionsOpen(true)} />}
          {/* The table's actions sit beside the connection dot on the tables screen, as a pencil alone. */}
          {tab === 'tables' && <TableActionsMenu icon disabled={!selectedTable}
            onCloseTable={() => setTableModal('close')} onMove={() => setTableModal('move')} onTransfer={() => setTableModal('transfer')} />}
          <ConnectionStatus />
          <span className="hidden text-sm text-text-secondary sm:inline">{user?.name}</span>
        </div>
      </header>
      <WorkspaceLinks current="terminal" />
      <OfflineBanner inHeader />
      </div>}
      {canWork && <PrintRequestsStrip requests={printRequests} onOpen={() => setPrintQueueOpen(true)} />}
      <CashShiftBanner
        bar={!wideLayout}
        promptOnEntry={canWork && !showShiftGate && tab !== 'profile' && !paymentOrder && !splitOrder
          && !functionsOpen && !orderArchiveOpen && !printQueueOpen}
        editor={cashShiftEditor}
        setEditor={setCashShiftEditor}
      />

      {showPushBanner && (
        <BackgroundPushBanner onEnable={pushNotifications.enable} />
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
      {wideLayout && posScreen()}

      {/* MOBILE: одна панель + нижняя навигация */}
      {!wideLayout && <main className="flex-1 overflow-hidden bg-white px-1 pb-0 pt-0.5">
        {tab === 'tables' && tablesPanel}
        {tab === 'menu' && mobileMenuNode}
        {tab === 'cart' && rightPanel}
        {tab === 'orders' && (
          viewingOrder ? (
            rightPanel
          ) : (
            <Panel title={ordersHeading} action={ordersActions}>
              {showRegister ? registerPanel : <div className="no-scrollbar overflow-y-auto">
                <OrdersList
                    showTypeFilter={canCreateDelivery}
                  orders={orders}
                  onOpen={openExistingOrder}
                  onClaimQr={claimQr}
                  claimPending={claimQrOrder.isPending}
                  onEdit={startEditOrder}
                  onCancel={requestOrderCancellation}
                  lastClosed={lastClosed}
                  onOpenClosed={openClosedOrder}
                />
              </div>}
            </Panel>
          )
        )}
        {tab === 'profile' &&
          (cabinetOpen ? (
            <div className="no-scrollbar h-full overflow-y-auto px-1 py-1">{cabinetNode}</div>
          ) : (
            <Panel title={t('Профиль')}>
              <div className="no-scrollbar overflow-y-auto">{profilePanel}</div>
            </Panel>
          ))}
      </main>}

      {/* Оверлей «Смена не начата» поверх контента вкладок (нижняя навигация остаётся видна) */}
      {!wideLayout && showShiftGate && <div className="absolute inset-0 z-30">{shiftGate}</div>}
      </div>

      {/* Корзина над нижней навигацией (только на экране меню) */}
      {!wideLayout && tab === 'menu' && !replacementTarget && !showShiftGate && (
        <MenuCartBar
          count={cart.lines.length}
          canOpenEmpty={newDelivery}
          total={cartTotals(cart.lines, roundCart).final}
          submitting={submitting}
          submitLabel={cartSubmitLabel}
          onOpenCart={() => setCartSheetOpen(true)}
          onSubmit={() => void (editing ? saveEditOrder() : submitCart())}
        />
      )}

      {/* Корзина как bottom sheet поверх меню */}
      <ModifierPicker line={modifierLine} portions={!modifierLine?.set && !replacementTarget} onClose={() => setModifierLine(null)} onConfirm={(modifiers, variant, quantity) => {
        if (!modifierLine) return;
        if (modifierLine.set) addSetToCart(modifierLine.dish, modifierLine.set.components, modifiers);
        else addDishToCart(modifierLine.dish, variant, modifierLine.weightGrams, modifiers, quantity);
        setModifierLine(null);
      }} />
      <CartSheet
        open={!wideLayout && cartSheetOpen && tab === 'menu' && canUseMenu && !replacementTarget}
        onClose={() => setCartSheetOpen(false)}
        submitting={create.isPending || addItems.isPending || editOrder.isPending}
        canSubmit={canWork && !sourceConflict}
        delivery={!!deliveryCart}
        typeControl={typeControl}
        roundTotal={roundCart}
        guests={phoneGuests}
        submitLabel={cartSubmitLabel}
        onSubmit={async () => {
          await (editing ? saveEditOrder() : submitCart());
          if (!newDelivery || !useCart.getState().target) setCartSheetOpen(false);
        }}
      />

      {/* Блок отмены действия с таймером — пока отмена заказа не ушла на сервер */}
      {pendingCancel && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-6 md:px-5">
          <div className="pointer-events-auto flex w-full max-w-2xl items-center gap-3.5 rounded-2xl border border-border bg-white px-4 py-3.5 shadow-soft sm:px-5">
            <UndoActionIcon />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-text-primary">
                {displayOrderNumber(pendingCancel.order.orderNumber)} · {orderPlaceLabel(pendingCancel.order, t)} — {t('отмена заказа')}
              </p>
              <p className="text-[13px] text-text-muted">
                {t('Отменится через')}{' '}
                <span className="font-semibold text-danger">
                  {String(Math.max(0, Math.ceil((pendingCancel.deadline - now) / 1000))).padStart(2, '0')} {t('сек')}
                </span>
              </p>
            </div>
            <button
              onClick={undoCancel}
              className="shrink-0 rounded-xl border border-primary bg-white px-5 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/5"
            >
              {t('Вернуть')}
            </button>
          </div>
        </div>
      )}

      {!wideLayout && <BottomNav tab={activeNavTab} setTab={changeTab} ordersCount={ordersAttentionCount} />}

      {orderArchiveOpen && <WaiterOrderArchive
        everyone={canViewAllOrders}
        titleActions={<TerminalFunctionsButton open={functionsOpen} onOpen={() => setFunctionsOpen(true)} />}
        onClose={() => setOrderArchiveOpen(false)}
        onNewOrder={() => {
          setOrderArchiveOpen(false);
          cart.endEditing();
          setSelectedCheckId(null);
          cart.select(null);
          changeTab('tables');
        }}
        canStartOrder={canWork}
        onPrint={canPrintReceipts || canRequestPrint ? (order, type) => void requestOrderReceipt(order, type) : undefined}
        printing={printingReceipt || createPrintRequest.isPending}
      />}

      {handoverOpen && <AtlasHandoverDialog handover={atlasHandover} onClose={() => setHandoverOpen(false)} />}
      {functionsOpen && (wideLayout || !waiterRole) && <TerminalFunctions
        pos={wideLayout}
        onClose={() => setFunctionsOpen(false)}
        onArchive={wideLayout ? boardView === 'archive' && tab !== 'profile' && !showRegister ? undefined : () => openPosArchive()
          : orderArchiveOpen ? undefined : () => setOrderArchiveOpen(true)}
        onAllOrders={canViewAllOrders ? () => {
          setOrderArchiveOpen(false);
          changeTab('orders');
          setShowAllOrders(true);
        } : undefined}
        onPrintQueue={canHandlePrintQueue ? () => setPrintQueueOpen(true) : undefined}
        printRequests={printRequests.length}
        onReport={canViewAllOrders && canTakePayment ? () => setReportOpen(true) : undefined}
        onAutoLock={wideLayout ? () => setAutoLockOpen(true) : undefined}
        canWork={canWork}
        onCashShift={(editor) => {
          setOrderArchiveOpen(false);
          setCashShiftEditor(editor);
        }}
        onDelivery={canCreateDelivery ? () => {
          setOrderArchiveOpen(false);
          startDelivery();
        } : undefined}
        onProfile={() => {
          setOrderArchiveOpen(false);
          changeTab('profile');
        }}
      />}

      {reportOpen && <TerminalReport onClose={() => setReportOpen(false)} />}
      {autoLockOpen && <AutoLockDialog onClose={() => setAutoLockOpen(false)} />}
      {foreignShiftOpen && (
        <Modal open kind="dialog" title={t('Чужая кассовая смена')} onClose={() => setForeignShiftOpen(false)} footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary btn-lg flex-1" onClick={() => setForeignShiftOpen(false)}>{t('Отмена')}</button>
            <button type="button" className="btn-primary btn-lg flex-1 font-semibold"
              onClick={() => { setForeignShiftOpen(false); setCashShiftEditor('close'); }}>{t('Закрыть кассовую смену')}</button>
          </div>
        }>
          <p className="text-sm text-text-secondary">
            {t('Сейчас открыта кассовая смена другого кассира')}{foreignCashShift?.openedByName ? ': ' + foreignCashShift.openedByName : ''}.{' '}
            {t('Закройте её и откройте свою, чтобы принимать оплату.')}
          </p>
        </Modal>
      )}
      {canHandlePrintQueue && canWork && printQueueOpen && <PrintRequestsWindow onClose={() => setPrintQueueOpen(false)} />}

      {canTakePayment && paymentOrder && (
        <PaymentModal
          key={paymentOrder.id}
          order={paymentOrder}
          wideLayout={wideLayout}
          initialSplitMode={paymentSplitMode}
          open={!!paymentOrder}
          onClose={() => setPaymentOrder(null)}
          onPaid={() => finishPayment(paymentOrder)}
          onSplitItems={canWork && canSplitOrder(paymentOrder) ? () => showSplitOrder(paymentOrder) : undefined}
        />
      )}

      {splitOrder && canTakePayment && <SplitOrderModal order={splitOrder}
        onClose={() => setSplitOrder(null)} onSplit={showNewCheck} />}

      {moveItems && !wideLayout && <MoveItemsModal order={orders.find((order) => order.id === moveItems.order.id) ?? moveItems.order}
        initialItemIds={moveItems.itemIds} halls={halls}
        onClose={() => setMoveItems(null)} onMoved={finishMoveItems} />}

      <CancelOrderModal
        open={!!cancelTarget}
        order={cancelTarget}
        submitting={cancelOrder.isPending}
        onClose={() => setCancelTarget(null)}
        onConfirm={confirmCancelOrder}
      />

      <InsufficientPermissionsModal
        key={administratorCallTarget?.lines?.map(({ item }) => item.id).join(',') ?? administratorCallTarget?.order.id ?? 'closed'}
        open={!!administratorCallTarget}
        onClose={closeAdministratorPrompt}
        onCallAdministrator={callAdministrator}
        lines={administratorCallTarget?.lines}
        onRequestCancellation={requestItemCancellation}
        requestError={itemCancellation.error ? apiError(itemCancellation.error) : undefined}
        submitting={administratorCall.isPending || itemCancellation.isPending}
      />

      {/* Нижний лист «Печать чека» (ожидание / распечатан / отклонён) */}
      <ReceiptPrintSheet />

      {/* Итоги смены после её завершения */}
      <ShiftSummaryModal
        shift={shiftSummary}
        open={!!shiftSummary}
        onClose={() => setShiftSummary(null)}
      />

      {/* Смена стола на экране меню */}
      {tablePickerOpen && (
        <TableSelectModal
          halls={halls}
          currentTableId={selectedTableId}
          onPick={pickMenuTable}
          onClose={() => { setTablePickerOpen(false); setChoosingDineInTable(false); }}
          useMap={settings.data?.useFloorPlan}
        />
      )}

      {/* Касса спрашивает всегда; телефон — только когда у выбранного стола уже есть свой черновик и корзина его заменит */}
      {pendingTableId && (
        <ConfirmDialog title="Сменить стол?" action={wideLayout ? 'Перенести' : 'Перенести и заменить'} danger={!wideLayout} onClose={() => setPendingTableId(null)}
          onConfirm={() => moveCartTo(pendingTableId)}>
          <p>{t(wideLayout ? 'В корзине уже есть блюда. Перенести корзину на другой стол?' : 'За этим столом уже выбраны блюда. Корзина заменит их.')}</p>
        </ConfirmDialog>
      )}

      {sourcePickerOpen && (
        <Modal open kind="sheet" title={t('Источник заказа')} onClose={() => setSourcePickerOpen(false)}>
          <div className="pos-dialog-list">
            {[{ id: null, name: t('Без источника') }, ...sourceChoices].map((source) => (
              <button key={source.id ?? 'none'} type="button" aria-pressed={cart.orderSourceId === source.id}
                className={`pos-tile${cart.orderSourceId === source.id ? ' pos-tile--accent' : ''}`}
                onClick={() => { cart.setOrderSource(source.id); setSourcePickerOpen(false); }}>{source.name}</button>
            ))}
          </div>
        </Modal>
      )}

      {lockOpen && (
        <Modal open kind="dialog" title={t('Выйти из кассы?')} onClose={() => setLockOpen(false)} footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary btn-lg flex-1" onClick={() => setLockOpen(false)}>{t('Отмена')}</button>
            <button type="button" className="btn-primary btn-lg flex-1 font-semibold"
              onClick={leaveTerminal}>{t('Выйти')}</button>
          </div>
        }>
          <p className="text-sm text-text-secondary">
            {t('Касса закроется до следующего входа. Рабочая и кассовая смены останутся открытыми, черновики заказов сохранятся.')}
          </p>
        </Modal>
      )}

      {/* Действия со столом */}
      {tableModal === 'close' && selectedTable && (
        <CloseTableModal
          table={selectedTable}
          hasActiveOrder={!!activeOrder}
          pending={closeTable.isPending}
          onConfirm={doCloseTable}
          onClose={() => setTableModal(null)}
        />
      )}
      {tableModal === 'move' && selectedTable && !(wideLayout && posOrderOpen) && (
        <MoveTableModal
          halls={halls}
          currentTableId={selectedTable.id}
          pending={moveTable.isPending}
          onConfirm={doMoveTable}
          onClose={() => setTableModal(null)}
        />
      )}
      {tableModal === 'transfer' && selectedTable && !(wideLayout && posOrderOpen) && (
        <TransferTableModal
          waiters={availableWaitersQ.data ?? []}
          loading={availableWaitersQ.isLoading}
          excludeWaiterId={displayedOrder?.waiter?.id ?? user?.id ?? null}
          pending={transferTable.isPending}
          onConfirm={doTransferTable}
          onClose={() => setTableModal(null)}
        />
      )}
    </div>
  );
}

function UndoActionIcon() {
  return <img src="/undo-action-icon.png" width={48} height={48} className="h-12 w-12 shrink-0" alt="" />;
}

export function Panel({
  title,
  action,
  children,
}: {
  title: string | null;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={`flex h-full flex-col bg-white px-1 ${title || action ? 'py-2' : 'pb-0 pt-0.5'} md:rounded-2xl md:border md:border-border/60 md:bg-card md:p-2 md:shadow-card xl:p-3`}>
      {(title || action) && (
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
          {title ? (
            <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function BackgroundPushBanner({ onEnable }: { onEnable: () => void }) {
  const t = useT();
  return (
    <div className="shrink-0 border-b border-border bg-warning/10 px-3 py-2">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary">{t('Фоновые уведомления выключены')}</p>
          <p className="truncate text-xs text-text-muted">
            {t('Включите уведомления, чтобы слышать готовность заказа в фоне.')}
          </p>
        </div>
        <button className="btn-primary btn-md shrink-0" onClick={onEnable}>
          {t('Включить')}
        </button>
      </div>
    </div>
  );
}

const NAV = [
  { key: 'tables', label: 'Столы', icon: <IconGrid />, motion: 'hop' },
  { key: 'menu', label: 'Меню', icon: <IconMenu />, motion: 'turn' },
  { key: 'orders', label: 'Заказы', icon: <IconList />, motion: 'pop' },
  { key: 'profile', label: 'Профиль', icon: <IconUser />, motion: 'wave' },
] as const;

export function BottomNav({
  tab,
  setTab,
  ordersCount,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  ordersCount: number;
}) {
  const t = useT();

  return (
    <SlidingTabs
      label={t('Разделы')}
      items={NAV.map((item) => ({ ...item, label: t(item.label), badge: item.key === 'orders' ? ordersCount : undefined }))}
      value={tab === 'cart' ? null : tab}
      onChange={setTab}
      draggable
      iconPill
      className="bottom-nav z-50 grid shrink-0 grid-cols-4 border-t border-border bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      pillClassName="rounded-xl bg-[var(--edu-selected)]"
      itemClassName={(active) => `flex flex-col items-center gap-1 py-2.5 text-[11px] motion-safe:transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${active ? 'text-primary' : 'text-text-muted'}`}
    />
  );
}

function pozLabel(n: number): string {
  const a = Math.abs(n) % 100;
  const b = n % 10;
  if (a > 10 && a < 20) return 'позиций';
  if (b === 1) return 'позиция';
  if (b >= 2 && b <= 4) return 'позиции';
  return 'позиций';
}

function MenuCartBar({
  count,
  canOpenEmpty,
  total,
  submitting,
  submitLabel,
  onOpenCart,
  onSubmit,
}: {
  count: number;
  canOpenEmpty: boolean;
  total: number;
  submitting: boolean;
  submitLabel: string;
  onOpenCart: () => void;
  onSubmit: () => void;
}) {
  const hasItems = count > 0;
  return (
    <div className="shrink-0 border-t border-border bg-white px-2 py-2 md:hidden">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenCart}
          disabled={!hasItems && !canOpenEmpty}
          className="flex min-w-0 shrink-0 items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5 text-left transition-colors enabled:hover:border-primary/40 disabled:opacity-60"
        >
          <span className="text-text-secondary">
            <IconCart />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block text-[11px] text-text-muted">
              {count} {pozLabel(count)}
            </span>
            <NumberTicker value={total} className="block text-sm font-semibold text-text-primary" />
          </span>
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!hasItems || submitting}
          className="btn-primary h-12 flex-1 rounded-lg font-semibold disabled:opacity-50"
        >
          {submitting ? <Spinner /> : submitLabel}
        </button>
      </div>
    </div>
  );
}

function IconGrid() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}
function IconMenu() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  );
}
function IconCart() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M3 4h2l2.4 12.3a1 1 0 0 0 1 .7h8.7a1 1 0 0 0 1-.8L21 8H6" />
      <circle cx="9" cy="20" r="1.4" />
      <circle cx="18" cy="20" r="1.4" />
    </svg>
  );
}
function IconList() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </svg>
  );
}
function IconUser() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}
