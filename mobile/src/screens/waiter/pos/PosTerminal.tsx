import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Text } from '@/components/typography';
import { useCashShift } from '@/features/cash-shifts/state';
import { useRadioOverlayBlocker, useRadioVisibility } from '@/features/ptt/radioVisibility';
import { usePermissions } from '@/hooks/usePermissions';
import { useCanTakePayment, usePlainWaiter } from '@/hooks/useTerminalRoles';
import { apiError } from '@/lib/api';
import { awaitsAtlasCourier, externalPaymentLabel, isAtlasOrder } from '@/lib/atlasOrder';
import { useT } from '@/lib/i18n';
import { OrdersScreen as OrdersRegister } from '@/screens/admin/OrdersScreen';
import { ProfileScreen } from '@/screens/profile/ProfileScreen';
import { usePosOrderSources } from '@/services/api/orderSources';
import { hasTickets, usePrepStations } from '@/services/api/prepStations';
import { usePublicSettings } from '@/services/api/settings';
import {
  useActiveOrders, useAvailableWaiters, useClaimQrOrder, useCloseTable, useHalls, useLastClosedOrder, useMoveTable, useRepeatTickets,
  useTransferTable, type ArchivePerson, type AvailableWaiter,
} from '@/services/api/waiter';
import { useAuth } from '@/store/auth';
import { NEW_DELIVERY_CART, isDeliveryCart, orderCartDestination, useCart } from '@/store/cart';
import { useNotifications } from '@/store/notifications';
import { useReplacement } from '@/store/replacement';
import { useTerminalLock } from '@/store/terminalLock';
import { TillBlock } from '@/theme';
import { usePos } from '@/theme/pos';
import { ORDER_STATUS } from '@/theme/status';
import type { Order } from '@/types';
import { tableLabel } from '@/utils/floorPlan';
import { displayOrderNumber, orderItemDisplayName, timeHM } from '@/utils/format';
import { useAtlasHandoverDialog } from '../AtlasHandoverDialog';
import { leaveTerminal, lockTerminal } from '../lockTerminal';
import { MenuScreen, type MenuApi } from '../MenuScreen';
import { OrderDetailScreen, type DetailApi } from '../OrderDetailScreen';
import { useOrderCancellation } from '../orderCancellation';
import { orderType, orderTypeLabel } from '../orderRules';
import type { CashShiftEditor } from '../TerminalFunctions';
import { CloseTableSheet } from '../TablesScreen';
import { useOrderReceiptRequest } from '../useOrderReceiptRequest';
import { AutoLockDialog } from './AutoLockDialog';
import { PosArchive } from './PosArchive';
import { PosBoard } from './PosBoard';
import { attentionCount, billPrintable, orderActions, orderPayable, ordersByTable, type BoardView } from './posModel';
import { DialogList, dialogListTile, PosDialog, PosEmpty, PosInfo, PosNotice, PosPage, PosRow, PosScreen, Tile } from './PosParts';
import { PosOrder } from './PosOrder';
import { PosProfile } from './PosProfile';
import { PosMoveTable, PosTransferTable } from './PosTableScreens';
import { useBackButton } from './useBackButton';

export type PosTab = 'board' | 'order' | 'register' | 'profile';
export type PosTerminalHandle = {
  openBoard: (view?: BoardView) => void;
  openRegister: () => void;
  openProfile: () => void;
  openAutoLock: () => void;
  startDelivery: () => void;
};

/**
 * The wide cash desk: a tablet or a computer (PWA WaiterApp `posScreen`). One screen at a time — the board of orders and
 * tables, one order, the register of all orders or the profile. The business of an order stays in MenuScreen (the draft
 * and what is sent) and OrderDetailScreen (the sent order), which draw themselves here through `pos`.
 */
export const PosTerminal = React.forwardRef<PosTerminalHandle, {
  canWork: boolean;
  /** «Смена не начата», in place of the tiles. */
  gate?: React.ReactNode;
  functionsOpen: boolean;
  onFunctions: () => void;
  onCashShift: (editor: CashShiftEditor) => void;
  onTab: (tab: PosTab, archive: boolean) => void;
  /** An order opened from a notification; `onTarget` is called once it is taken. */
  target: { orderId?: string } | null;
  onTarget: () => void;
}>(function PosTerminal({ canWork, gate, functionsOpen, onFunctions, onCashShift, onTab, target, onTarget }, ref) {
  const t = useT();
  const c = usePos();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const push = useNotifications((state) => state.push);
  const { canAction } = usePermissions();
  const canTakePayment = useCanTakePayment();
  const canCreateDelivery = canAction('createDeliveryOrders');
  const viewAllOrders = canAction('viewAllOrders');
  const canPrintReceipts = canAction('printReceipts');
  const canManageCash = canAction('financeCashShifts');
  const settings = usePublicSettings();
  const ordersQ = useActiveOrders();
  const hallsQ = useHalls();
  const orders = React.useMemo(() => ordersQ.data ?? [], [ordersQ.data]);
  const halls = React.useMemo(() => hallsQ.data ?? [], [hallsQ.data]);
  const byTable = React.useMemo(() => ordersByTable(orders), [orders]);
  const lastClosed = useLastClosedOrder(user?.role === 'WAITER').data ?? null;
  const sources = usePosOrderSources().data ?? [];
  const cart = useCart();
  const replacement = useReplacement((state) => state.target);
  const clearReplacement = useReplacement((state) => state.clear);
  const claimQr = useClaimQrOrder();
  const receipt = useOrderReceiptRequest();
  const closeTable = useCloseTable();
  const moveTable = useMoveTable();
  const transferTable = useTransferTable();
  const cashShift = useCashShift(canManageCash);
  const { stations } = usePrepStations();
  const repeatTickets = useRepeatTickets();
  const plainWaiter = usePlainWaiter();
  const pinUserId = useTerminalLock((state) => state.pinUserId);
  const cabinetOpen = useRadioVisibility((state) => state.cabinetOpen);

  const [tab, setTab] = React.useState<PosTab>('board');
  const [boardView, setBoardView] = React.useState<BoardView>('orders');
  /** Whose checks the archive shows; it stays while the till goes to an order and back. */
  const [archivePerson, setArchivePerson] = React.useState<ArchivePerson | null>(null);
  /**
   * The order on screen; a new one has none. It is not always the cart's: the last closed one is only looked at, and a
   * paid one lets its table go while its receipt is still on screen.
   */
  const [viewingId, setViewingId] = React.useState<string | null>(null);
  // The order's own actions choose another one through the cart: the next check, the table the dishes went to.
  const [cartOrderId, setCartOrderId] = React.useState(cart.activeOrderId);
  if (cartOrderId !== cart.activeOrderId) {
    setCartOrderId(cart.activeOrderId);
    if (cart.activeOrderId && viewingId) setViewingId(cart.activeOrderId);
  }
  const [tableModal, setTableModal] = React.useState<'close' | 'move' | 'transfer' | null>(null);
  const [dialog, setDialog] = React.useState<'lock' | 'autoLock' | 'foreignShift' | 'source' | null>(null);
  const [profileKey, setProfileKey] = React.useState(0);
  const waitersQ = useAvailableWaiters(tableModal === 'transfer');
  const closeDialog = () => setDialog(null);
  const toBoard = React.useCallback(() => { setViewingId(null); setTableModal(null); setTab('board'); }, []);
  const cancellation = useOrderCancellation(toBoard);
  const handover = useAtlasHandoverDialog();
  const say = (message: string, type: 'error' | 'success') => push({ message, type, at: new Date().toISOString() });
  const failed = (error: unknown) => say(apiError(error), 'error');

  // Cashiers who take turns with a PIN each keep a cash shift of their own: the one who came does not take money into
  // the shift of the one who left. Those who cannot open a shift keep paying into the open one.
  const openShift = cashShift.data?.enabled ? cashShift.data.current : null;
  const foreignShift = user && pinUserId === user.id && canManageCash && openShift?.openedById && openShift.openedById !== user.id ? openShift : null;
  const foreignName = foreignShift?.openedByName ? `: ${foreignShift.openedByName}` : '';

  const selectedTable = halls.flatMap((hall) => hall.tables).find(({ id }) => id === cart.tableId) ?? null;
  const newDelivery = cart.tableId === NEW_DELIVERY_CART.id;
  const orderId = viewingId ?? cart.activeOrderId;
  const ownsDraft = !viewingId || viewingId === cart.activeOrderId;
  const editing = ownsDraft && !!cart.editingOrderId && cart.editingOrderId === cart.activeOrderId;
  const orderOpen = tab === 'order' && !gate && (!!viewingId || (!!cart.tableId && (!!cart.activeOrderId || !!selectedTable || newDelivery)));
  // The order let its table go (paid, cancelled, merged from elsewhere): the board is back.
  React.useEffect(() => { if (tab === 'order' && !gate && !orderOpen && !hallsQ.isLoading) toBoard(); }, [gate, hallsQ.isLoading, orderOpen, tab, toBoard]);

  const shownTab = orderOpen ? 'order' : tab === 'order' ? 'board' : tab;
  const archiveShown = shownTab === 'board' && boardView === 'archive';
  React.useEffect(() => onTab(shownTab, archiveShown), [onTab, shownTab, archiveShown]);
  // PWA radioButtonVisible: the radio is on the board and in the profile only.
  useRadioOverlayBlocker(shownTab === 'order' || shownTab === 'register' || (shownTab === 'profile' && cabinetOpen));

  /** «Назад» of the order screen: an unsaved edit is dropped, a draft of a new order stays with its table. */
  function leaveOrder() {
    if (editing) cart.cancelEditing();
    clearReplacement();
    toBoard();
  }
  function back() {
    if (tab === 'profile' && cabinetOpen) setProfileKey((key) => key + 1);
    else if (tableModal) setTableModal(null);
    else if (tab === 'order') leaveOrder();
    else toBoard();
  }
  useBackButton(() => { if (tab === 'board') return false; back(); });

  function openOrder(order: Order) {
    clearReplacement();
    setViewingId(order.id);
    setTableModal(null);
    cart.selectTable(orderCartDestination(order), order.id);
    setTab('order');
  }
  /** A paid order: only looked at, with the actions for its dishes; the draft and the table stay. */
  function openClosed(order: Order) {
    queryClient.setQueryData(['orders', 'detail', order.id], order);
    setTableModal(null);
    setViewingId(order.id);
    setTab('order');
  }
  function claim(order: Order) {
    if (!canWork) { say('Сначала начните смену в профиле.', 'error'); return; }
    claimQr.mutate(order.id, {
      onSuccess: (updated) => {
        say(`${t('QR-заказ взят')} · ${tableLabel(updated.table, t('Стол'))}`, 'success');
        openOrder(updated);
      },
      onError: failed,
    });
  }
  const occupiedByOther = (table: { occupiedBy?: { id: string; name: string } | null }) =>
    // The till's cashier works on every table, whoever serves it.
    table.occupiedBy && table.occupiedBy.id !== user?.id && !viewAllOrders ? table.occupiedBy.name : null;
  const cartTable = (tableId: string) => {
    for (const hall of halls) for (const table of hall.tables) if (table.id === tableId) return { table, cart: { id: table.id, number: table.number, name: table.name, hallName: hall.name } };
    return null;
  };
  function pickTable(tableId: string) {
    const found = cartTable(tableId);
    if (!found) return;
    const other = occupiedByOther(found.table);
    if (other) { say(`${t('Этот стол занят другим официантом')}: ${other}`, 'error'); return; }
    const current = byTable.get(tableId)?.id ?? null;
    clearReplacement();
    setViewingId(current);
    cart.selectTable(found.cart, current);
    setTab('order');
  }
  function startDelivery() {
    if (!canCreateDelivery || !canWork) return;
    clearReplacement();
    setViewingId(null);
    setTableModal(null);
    cart.selectTable(NEW_DELIVERY_CART);
    setTab('order');
  }
  React.useImperativeHandle(ref, () => ({
    openBoard: (view) => { toBoard(); if (view) setBoardView(view); },
    openRegister: () => { toBoard(); setTab('register'); },
    openProfile: () => { toBoard(); setTab('profile'); },
    openAutoLock: () => setDialog('autoLock'),
    startDelivery,
  }));

  // A notification leads to its order: an open one with its table, any other only to look at.
  React.useEffect(() => {
    if (!target || (target.orderId && !ordersQ.isFetched)) return;
    onTarget();
    const order = orders.find(({ id }) => id === target.orderId);
    if (order) openOrder(order);
    else if (target.orderId) { setTableModal(null); setViewingId(target.orderId); setTab('order'); }
    else { toBoard(); setBoardView('orders'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, ordersQ.isFetched]);

  /** The lock button: always the PIN screen. The plain exit is offered only when the till cannot be locked. */
  async function lockRegister() {
    try {
      await lockTerminal();
    } catch {
      // Offline, or a server without PIN entry yet: the plain exit still works.
      setDialog('lock');
    }
  }

  function doCloseTable() {
    if (!selectedTable) return;
    closeTable.mutate(selectedTable.id, {
      onSuccess: () => {
        say('Стол успешно закрыт', 'success');
        // A closed table is no longer the one being served: the menu does not open for it.
        const current = useCart.getState();
        if (current.tableId && !isDeliveryCart(current.tableId)) current.clearTable();
        toBoard();
      },
      onError: failed,
    });
  }
  function doMoveTable(targetTableId: string) {
    if (!selectedTable) return;
    moveTable.mutate({ tableId: selectedTable.id, targetTableId }, {
      onSuccess: (updated) => {
        cart.selectTable({ id: updated.table.id, number: updated.table.number, name: updated.table.name, hallName: updated.table.hall?.name }, updated.id);
        const name = cartTable(updated.table.id)?.table.name;
        say(`${t('Заказ перенесён на стол')} ${name ? `«${name}»` : `№${updated.table.number}`}`, 'success');
        setTableModal(null);
      },
      onError: failed,
    });
  }
  function doTransferTable(waiter: AvailableWaiter) {
    if (!selectedTable) return;
    transferTable.mutate({ tableId: selectedTable.id, waiterId: waiter.id }, {
      onSuccess: () => { say(`${t('Стол передан официанту')} ${waiter.name}`, 'success'); setTableModal(null); },
      onError: failed,
    });
  }

  function repeatOrderTickets(order: Order) {
    repeatTickets.mutate(order.id, { onSuccess: () => say('Бегунок отправлен на печать', 'success'), onError: failed });
  }

  function orderScreen(menu: MenuApi, detail?: DetailApi) {
    const order = detail?.order;
    const closed = !!order && ['paid', 'cancelled'].includes(order.status);
    const canUseMenu = !!(selectedTable || (newDelivery ? canCreateDelivery : cart.activeOrderId && order))
      // An Atlas order keeps the composition the client ordered and paid in Atlas: nothing is added to it here.
      && !(order && isAtlasOrder(order));
    const menuEnabled = canUseMenu && !menu.sourceConflict && ownsDraft && !closed;
    const type = order ? orderType(order.source) : newDelivery ? 'delivery' : 'dine_in';
    const dineIn = type === 'dine_in';
    const typeLabel = t(orderTypeLabel(type));
    const table = order ? order.table : selectedTable;
    const paidOutside = order ? externalPaymentLabel(order) : null;
    const lines = ownsDraft ? cart.lines : [];
    const sourceName = order?.orderSourceNameSnapshot ?? sources.find(({ id }) => id === cart.orderSourceId)?.name;
    const facts = [
      dineIn && table ? `${t('Стол')}: ${table.name || table.number}` : typeLabel,
      dineIn ? order ? order.table.hall?.name : cart.hallName : undefined,
      order ? order.waiter?.name : user?.name,
      order ? t(ORDER_STATUS[order.status].label) : undefined,
      sourceName,
    ].filter((fact): fact is string => !!fact);
    const allTakeaway = lines.length > 0 && lines.every((line) => line.takeaway);
    const run: Record<string, () => void> = {
      'cancel-edit': leaveOrder,
      precheck: () => { if (order) void receipt.request(order.id, 'preliminary'); },
      edit: () => detail?.edit(),
      tickets: () => { if (order) repeatOrderTickets(order); },
      'print-bill': () => { if (order) void receipt.request(order.id, 'preliminary'); },
      'print-receipt': () => { if (order) void receipt.request(order.id, 'receipt'); },
      source: () => setDialog('source'),
      takeaway: () => cart.setAllTakeaway(!allTakeaway),
      move: () => setTableModal('move'),
      transfer: () => setTableModal('transfer'),
      close: () => setTableModal('close'),
      cancel: () => { if (order) cancellation.requestCancelOrder(order); },
      clear: cart.clear,
    };
    const actions = orderActions({
      order, editing, closed, ownsDraft, menuEnabled, dineIn, atlas: !!order && isAtlasOrder(order), table: !!selectedTable,
      printable: !!order && billPrintable(order), canPrint: receipt.available, canPrintBill: canPrintReceipts || viewAllOrders, printing: receipt.pending,
      tickets: order && hasTickets(order, stations) ? { busy: repeatTickets.isPending } : undefined,
      sources: sources.length > 0 || !!cart.orderSourceId, lines: lines.length, allTakeaway, submitting: menu.submitting,
      draftLocked: lines.some((line) => line.editAllowed === false || line.cancelAllowed === false),
    }).map((action) => ({ ...action, onPress: run[action.key] }));

    return (
      <PosOrder
        key={order?.id ?? cart.tableId ?? 'none'}
        menu={menu} detail={detail} order={order} ownsDraft={ownsDraft} editing={editing} replacing={!!replacement}
        title={editing ? t('Редактировать заказ') : order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : t('Новый заказ')}
        facts={facts} time={order ? timeHM(order.createdAt) : undefined}
        onBack={leaveOrder} attentionCount={attentionCount(orders)} onAttention={() => { leaveOrder(); setBoardView('orders'); }}
        typeLabel={typeLabel} delivery={!dineIn}
        onType={canCreateDelivery && !order && !cart.activeOrderId && !viewingId && canWork && !menu.submitting ? () => menu.switchOrderType(newDelivery ? 'dine_in' : 'delivery') : undefined}
        menuEnabled={menuEnabled} actions={actions} canSave={canWork && !menu.sourceConflict}
        onBlockedSave={() => say(menu.sourceConflict ? 'Очистите черновик, чтобы добавить позиции в открытый заказ.' : 'Сначала начните смену в профиле.', 'error')}
        payable={!!order && !paidOutside && orderPayable(order, { canTakePayment, paidOutside: !!paidOutside, owned: ownsDraft })}
        paidOutside={paidOutside && order?.status !== 'cancelled' && order?.status !== 'rejected' ? paidOutside : undefined}
        onHandover={order && canWork && awaitsAtlasCourier(order) ? handover.show : undefined}
        guestMode={!!settings.data?.guestSystem && dineIn}
        notice={replacement ? <PosNotice action="Отмена" onAction={clearReplacement}>{`${t('Выберите блюдо на замену')}: ${orderItemDisplayName(replacement.item)}`}</PosNotice>
          : menu.sourceConflict && ownsDraft ? <PosNotice action="Очистить черновик" onAction={cart.clear}>У черновика и открытого заказа разные источники.</PosNotice> : null}
      />
    );
  }

  const cashClosed = canManageCash && !!cashShift.data?.enabled && !cashShift.data.current;
  const screen = () => {
    if (tab === 'profile' && !plainWaiter && user) {
      const takesPayments = viewAllOrders && canTakePayment;
      return <PosProfile takesPayments={takesPayments} onBack={back} onChecks={() => {
        setArchivePerson(viewAllOrders ? { kind: takesPayments ? 'cashier' : 'waiter', id: user.id, name: user.name } : null);
        toBoard();
        setBoardView('archive');
      }} />;
    }
    if (tab === 'profile') {
      return <PosPage title={t('Профиль')} onBack={back}>
        <View style={styles.profile}><TillBlock><ProfileScreen key={profileKey} /></TillBlock></View>
      </PosPage>;
    }
    if (orderOpen && selectedTable && ownsDraft && (tableModal === 'move' || tableModal === 'transfer')) {
      const order = cart.activeOrderId ? orders.find(({ id }) => id === cart.activeOrderId) : undefined;
      const common = { table: selectedTable, hallName: cart.hallName ?? undefined, order, onClose: () => setTableModal(null) };
      return tableModal === 'move'
        ? <PosMoveTable {...common} halls={halls} viewerId={viewAllOrders || user?.role !== 'WAITER' ? null : user.id} ordersByTable={byTable}
          busy={moveTable.isPending} onConfirm={doMoveTable} />
        : <PosTransferTable {...common} waiters={waitersQ.data ?? []} loading={waitersQ.isLoading} excludeWaiterId={order?.waiter?.id ?? user?.id ?? null}
          busy={transferTable.isPending} onConfirm={doTransferTable} />;
    }
    if (orderOpen) {
      return <MenuScreen pos={{
        render: (menu) => orderId ? <OrderDetailScreen key={orderId} pos={{
          orderId, render: (detail) => orderScreen(menu, detail), onClose: () => { toBoard(); setBoardView('orders'); },
          empty: <EmptyOrder onBack={leaveOrder} loading={!ordersQ.isFetched} />,
          paymentBlocked: () => { if (foreignShift) setDialog('foreignShift'); return !!foreignShift; },
        }} /> : orderScreen(menu),
        onDone: (mode) => { toBoard(); if (mode === 'create') setBoardView('orders'); },
      }} />;
    }
    if (tab === 'register' && !gate) {
      return <PosPage title={t('Все заказы')} onBack={toBoard}><OrdersRegister scope="terminal" /></PosPage>;
    }
    if (boardView === 'archive') {
      return <PosArchive person={archivePerson} onPerson={setArchivePerson} everyone={viewAllOrders} canWork={canWork} onView={setBoardView}
        onPrint={receipt.available ? (order, type) => void receipt.request(order.id, type) : undefined} printing={receipt.pending}
        functionsOpen={functionsOpen} onFunctions={onFunctions} onLock={() => void lockRegister()} />;
    }
    return (
      <PosBoard view={boardView} onView={setBoardView} orders={orders} lastClosed={lastClosed} halls={halls} ordersByTable={byTable}
        selectedTableId={selectedTable?.id ?? null} useMap={settings.data?.useFloorPlan}
        // Whoever sees every order sees every table at its real stage, not merely as taken.
        tableViewerId={viewAllOrders || user?.role !== 'WAITER' ? null : user.id}
        attentionCount={attentionCount(orders)} canWork={canWork} loading={ordersQ.isLoading || hallsQ.isLoading}
        onOpenOrder={openOrder} onClaimQr={claim} onOpenClosed={openClosed} onSelectTable={pickTable}
        onQuickCheck={canCreateDelivery ? startDelivery : undefined}
        onHandover={canWork && orders.some(awaitsAtlasCourier) ? handover.show : undefined} functionsOpen={functionsOpen} onFunctions={onFunctions}
        onLock={() => void lockRegister()} gate={gate}
        banner={gate ? null : cashClosed ? <PosNotice action="Открыть кассовую смену" onAction={() => onCashShift('open')}>Кассовая смена не открыта</PosNotice>
          : foreignShift ? <PosNotice action="Закрыть кассовую смену" onAction={() => onCashShift('close')}>{t('Открыта кассовая смена другого кассира') + foreignName}</PosNotice> : null} />
    );
  };

  return <View style={styles.fill}>
    {screen()}
    {cancellation.node}
    {handover.node}
    <CloseTableSheet visible={tableModal === 'close' && !!selectedTable} table={selectedTable} hasActiveOrder={!!cart.activeOrderId}
      pending={closeTable.isPending} onConfirm={doCloseTable} onClose={() => setTableModal(null)} />
    {dialog === 'autoLock' ? <AutoLockDialog onClose={closeDialog} /> : null}
    {dialog === 'lock' ? <PosDialog title="Выйти из кассы?" onClose={closeDialog} footer={<PosRow>
      <Tile grow onPress={closeDialog}>Отмена</Tile>
      <Tile grow kind="accent" onPress={leaveTerminal}>Выйти</Tile>
    </PosRow>}>
      <Text translate style={[styles.text, { color: c.soft }]}>
        Касса закроется до следующего входа. Рабочая и кассовая смены останутся открытыми, черновики заказов сохранятся.
      </Text>
    </PosDialog> : null}
    {dialog === 'foreignShift' ? <PosDialog title="Чужая кассовая смена" onClose={closeDialog} footer={<PosRow>
      <Tile grow onPress={closeDialog}>Отмена</Tile>
      <Tile grow kind="accent" onPress={() => { closeDialog(); onCashShift('close'); }}>Закрыть кассовую смену</Tile>
    </PosRow>}>
      <Text style={[styles.text, { color: c.soft }]}>
        {`${t('Сейчас открыта кассовая смена другого кассира')}${foreignName}. ${t('Закройте её и откройте свою, чтобы принимать оплату.')}`}
      </Text>
    </PosDialog> : null}
    {dialog === 'source' ? <PosDialog title="Источник заказа" onClose={closeDialog}>
      <DialogList>
        {[{ id: null, name: t('Без источника') }, ...sources].map(({ id, name }) => <Tile key={id ?? 'none'} square translate={false} style={dialogListTile}
          kind={cart.orderSourceId === id ? 'accent' : 'plain'} pressed={cart.orderSourceId === id}
          onPress={() => { cart.setOrderSource(id); closeDialog(); }}>{name}</Tile>)}
      </DialogList>
    </PosDialog> : null}
  </View>;
});

/** The order is still loading, or it is gone. */
function EmptyOrder({ onBack, loading }: { onBack: () => void; loading: boolean }) {
  const t = useT();
  return <PosScreen>
    <PosRow><Tile fixed onPress={onBack}>Назад</Tile><PosInfo title={t('Заказ')} /></PosRow>
    <PosEmpty>{loading ? 'Загрузка…' : 'Заказ не найден'}</PosEmpty>
  </PosScreen>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  profile: { flex: 1, width: '100%', maxWidth: 672, alignSelf: 'center' },
  text: { fontSize: 15, lineHeight: 21 },
});
