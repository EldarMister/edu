import { OrdersScreen as OrdersRegister } from '@/screens/admin/OrdersScreen';
import { TERMINAL_ORDER_TYPES, orderType, type TerminalOrderType } from './orderRules';
import { FlatList, RefreshControl, View, SafeAreaView } from '@/components/themed';
import React, { memo } from 'react';
import { Image, StyleSheet, useWindowDimensions, type ViewInstance as RNView } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useNavigation } from '@react-navigation/native';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, Card, EmptyState, Loading } from '@/components/ui';
import { popTiming } from '@/components/motion';
import { PwaIcon } from '@/components/PwaIcon';
import { OrderBadge } from '@/components/StatusBadge';
import { colors, fontSize, softShadow, spacing, useThemeColor, useThemedStyle } from '@/theme';
import Svg, { Circle } from 'react-native-svg';
import { posDishesQuery, useActiveOrders, useCallAdministrator, useCancelOrder, useClaimQrOrder, useDishes, useLastClosedOrder } from '@/services/api/waiter';
import { useQueryClient } from '@tanstack/react-query';
import { orderCartDestination, useCart } from '@/store/cart';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { orderToCartLines } from '@/utils/orderCart';
import { usePublicSettings } from '@/services/api/settings';
import { waiterOrderPermission } from '@/lib/order-permissions';
import { apiError } from '@/lib/api';
import { useTerminalUi } from '@/store/terminal';
import { useAuth } from '@/store/auth';
import { isAxiosError } from 'axios';
import type { Order } from '@/types';
import { InsufficientPermissionsSheet } from './InsufficientPermissionsSheet';
import { canWaiterCancelOrder, orderLocation } from './orderRules';
import { SlidingTabs } from '@/components/SlidingTabs';
import { useT } from '@/lib/i18n';
import { tableLabel } from '@/utils/floorPlan';

/** Кастомная PNG-иконка отмены действия (красный круг) — как на PWA. */
const UNDO_ACTION_ICON = require('../../../assets/undo-action-icon.png');

const CANCEL_UNDO_SECONDS = 6;
const CANCEL_REASONS = ['Клиент передумал', 'Ошибка официанта', 'Другое'] as const;
const DEFAULT_CANCEL_REASON = CANCEL_REASONS[0];

type PendingCancel = { order: Order; reason: string; deadline: number };

export function OrdersScreen() {
  const actionSurface = useThemedStyle(styles.actionsMenuOverlay);
  const navigation = useNavigation<any>();
  const t = useT();
  const rootRef = React.useRef<View>(null);
  const { width: screenWidth } = useWindowDimensions();
  // PWA OrdersList is one column (space-y-3); from 768px it is centred in max-w-3xl.
  const wideOrders = screenWidth >= 768;
  const orderGrid = { columns: 1 };
  const orders = useActiveOrders();
  const queryClient = useQueryClient();
  const waiter = useAuth((state) => state.user?.role === 'WAITER');
  // Последний закрытый заказ официанта (сегодня): упаковать, заявка на статус или возврат.
  const lastClosedQ = useLastClosedOrder(waiter);
  const lastClosed = lastClosedQ.data ?? null;
  const settings = usePublicSettings();
  const policies = settings.data?.waiterOrderPermissions;
  const dishes = useDishes();
  const selectTable = useCart((s) => s.selectTable);
  const { canAction, canOwnerOperation } = usePermissions();
  const owner = useAuth((state) => state.user?.role === 'OWNER');
  const canViewAllOrders = canAction('viewAllOrders');
  const canCreateDelivery = canAction('createDeliveryOrders');
  const canCancelOrder = canOwnerOperation('cancelOrders');
  const startEditing = useCart((s) => s.startEditing);
  const push = useNotifications((s) => s.push);
  const cancel = useCancelOrder();
  const claimQr = useClaimQrOrder();
  const administratorCall = useCallAdministrator();
  const showAllOrders = useTerminalUi((state) => state.showAllOrders);
  const setShowAllOrders = useTerminalUi((state) => state.setShowAllOrders);
  const showRegister = canViewAllOrders && showAllOrders;
  const [typeFilter, setTypeFilter] = React.useState<TerminalOrderType | 'all'>('all');
  // PWA: переключатель «Все / В зале / Доставка» только для тех, кто оформляет доставку.
  const shownType = canCreateDelivery ? typeFilter : 'all';
  const [menuFor, setMenuFor] = React.useState<{ order: Order; top: number; left: number } | null>(null);
  const [menuRender, setMenuRender] = React.useState<{ order: Order; top: number; left: number } | null>(null);
  const menuProgress = useSharedValue(0);
  const clearMenuRender = React.useCallback(() => setMenuRender(null), []);
  const [cancelTarget, setCancelTarget] = React.useState<Order | null>(null);
  const [administratorTarget, setAdministratorTarget] = React.useState<Order | null>(null);
  const [cancelReason, setCancelReason] = React.useState<string>(DEFAULT_CANCEL_REASON);
  const [cancelOther, setCancelOther] = React.useState('');
  const [pendingCancel, setPendingCancel] = React.useState<PendingCancel | null>(null);
  const [now, setNow] = React.useState(Date.now());

  const sorted = React.useMemo(() => {
    const attention = (o: Order) =>
      o.requiresWaiterDecision || ['ready', 'rejected'].includes(o.status) ? 1 : 0;
    return (orders.data ?? []).filter((order) => shownType === 'all' || orderType(order.source) === shownType).sort((a, b) => {
      const d = attention(b) - attention(a);
      if (d !== 0) return d;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [orders.data, shownType]);

  const closeMenu = React.useCallback(() => {
    setMenuFor(null);
    menuProgress.value = withTiming(
      0,
      {
        duration: popTiming.exitMs,
        easing: popTiming.easing,
      },
      (finished) => {
        if (finished) runOnJS(clearMenuRender)();
      },
    );
  }, [clearMenuRender, menuProgress]);

  const showMenu = React.useCallback((next: { order: Order; top: number; left: number }) => {
    setMenuFor(next);
    setMenuRender(next);
    menuProgress.value = 0;
    menuProgress.value = withTiming(1, {
      duration: popTiming.enterMs,
      easing: popTiming.easing,
    });
  }, [menuProgress]);

  const menuStyle = useAnimatedStyle(() => ({
    opacity: menuProgress.value,
    transform: [
      { translateY: interpolate(menuProgress.value, [0, 1], [-6, 0]) },
      { scale: interpolate(menuProgress.value, [0, 1], [0.98, 1]) },
    ],
  }));

  const openOrder = React.useCallback((order: Order) => {
    navigation.navigate('OrderDetail', { orderId: order.id });
  }, [navigation]);

  /** Оплаченный заказ: только просмотр и действия по блюдам, корзина и стол не трогаются. */
  const openClosedOrder = React.useCallback((order: Order) => {
    queryClient.setQueryData(['orders', 'detail', order.id], order);
    navigation.navigate('OrderDetail', { orderId: order.id });
  }, [navigation, queryClient]);

  const navigateToMenu = React.useCallback(() => {
    requestIdleCallback(() => {
      navigation.getParent()?.navigate('Menu');
    });
  }, [navigation]);

  const editOrder = React.useCallback(async (order: Order) => {
    closeMenu();
    const permission = waiterOrderPermission(order, 'edit', policies);
    if (!permission.allowed) {
      push({ message: permission.reason, type: 'error', at: new Date().toISOString() });
      return;
    }
    let menu = dishes.data ?? [];
    if (order.orderSourceId) {
      // Prices and dishes of the order's own source (PWA posDishesQuery).
      try {
        menu = await queryClient.fetchQuery({ ...posDishesQuery(order.orderSourceId, order.id), staleTime: 0 });
      } catch (error) {
        push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
        return;
      }
    }
    const lines = orderToCartLines(order, menu, policies);
    if (lines.length === 0) {
      push({ message: 'В заказе есть удалённое из меню блюдо. Используйте отмену отдельной позиции или обратитесь к администратору.', type: 'error', at: new Date().toISOString() });
      return;
    }
    startEditing(
      orderCartDestination(order),
      { id: order.id, orderNumber: order.orderNumber, comment: order.comment, orderSourceId: order.orderSourceId },
      lines,
    );
    push({ message: `Редактирование ${displayOrderNumber(order.orderNumber)}`, type: 'info', at: new Date().toISOString() });
    navigateToMenu();
  }, [closeMenu, dishes.data, navigateToMenu, policies, push, queryClient, startEditing]);

  const commitCancel = React.useCallback((pending: PendingCancel) => {
    setPendingCancel((current) => (
      current?.order.id === pending.order.id && current.deadline === pending.deadline ? null : current
    ));
    cancel.mutate(
      { orderId: pending.order.id, reason: pending.reason || undefined },
      {
        onSuccess: () => push({ message: 'Заказ отменён', type: 'danger', at: new Date().toISOString() }),
        onError: (e: unknown) => {
          if (isAxiosError(e) && e.response?.status === 403) setAdministratorTarget(pending.order);
          else push({ message: apiError(e), type: 'error', at: new Date().toISOString() });
        },
      },
    );
  }, [cancel, push]);

  React.useEffect(() => {
    if (!pendingCancel) return undefined;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 250);
    const timeout = setTimeout(() => commitCancel(pendingCancel), Math.max(0, pendingCancel.deadline - Date.now()));
    return () => {
      clearInterval(tick);
      clearTimeout(timeout);
    };
  }, [commitCancel, pendingCancel]);

  const requestCancelOrder = React.useCallback((order: Order) => {
    closeMenu();
    // PWA requestOrderCancellation: без права отмены — экран «Недостаточно прав».
    if (!canCancelOrder || (!owner && !canWaiterCancelOrder(order, policies))) {
      setAdministratorTarget(order);
      return;
    }
    setCancelReason(DEFAULT_CANCEL_REASON);
    setCancelOther('');
    setCancelTarget(order);
  }, [canCancelOrder, closeMenu, owner, policies]);

  const confirmCancelOrder = React.useCallback(() => {
    if (!cancelTarget) return;
    if (pendingCancel) commitCancel(pendingCancel);
    const finalReason = cancelReason === 'Другое' ? cancelOther.trim() || 'Другое' : cancelReason;
    setPendingCancel({
      order: cancelTarget,
      reason: finalReason,
      deadline: Date.now() + CANCEL_UNDO_SECONDS * 1000,
    });
    setCancelTarget(null);
    setCancelReason(DEFAULT_CANCEL_REASON);
    setCancelOther('');
  }, [cancelOther, cancelReason, cancelTarget, commitCancel, pendingCancel]);

  const undoCancel = React.useCallback(() => {
    setPendingCancel(null);
    push({ message: 'Отмена заказа отменена', type: 'info', at: new Date().toISOString() });
  }, [push]);

  const claimOrder = React.useCallback((order: Order) => {
    claimQr.mutate(order.id, {
      onSuccess: (updated) => {
        selectTable(
          { id: updated.table.id, number: updated.table.number, name: updated.table.name, hallName: updated.table.hall?.name },
          updated.id,
        );
        // PWA WaiterApp claimQrOrder: the same notice as in order details.
        push({ message: `${t('QR-заказ взят')} · ${tableLabel(updated.table, t('Стол'))}`, type: 'success', at: new Date().toISOString() });
        navigation.navigate('OrderDetail', { orderId: updated.id });
      },
      onError: (e: unknown) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
    });
  }, [claimQr, navigation, push, selectTable, t]);

  const renderOrder = React.useCallback(({ item }: { item: Order }) => (
    <View style={styles.orderItem}><OrderCard
      order={item}
      menuOpen={menuFor?.order.id === item.id}
      claimPending={claimQr.isPending}
      onOpen={openOrder}
      onClaim={claimOrder}
      onToggleMenu={(anchor) => {
        if (menuFor?.order.id === item.id) {
          closeMenu();
          return;
        }
        rootRef.current?.measureInWindow((rootX, rootY) => {
          const menuWidth = 208;
          const left = Math.min(
            screenWidth - menuWidth - spacing.lg,
            Math.max(spacing.lg, anchor.pageX - rootX + anchor.width - menuWidth),
          );
          showMenu({ order: item, top: Math.max(spacing.sm, anchor.pageY - rootY + anchor.height + 6), left });
        });
      }}
    />
    </View>
  ), [claimOrder, claimQr.isPending, closeMenu, menuFor?.order.id, openOrder, screenWidth, showMenu]);

  const keyOrder = React.useCallback((order: Order) => order.id, []);

  return (
    <SafeAreaView ref={rootRef} style={styles.safe} edges={[]}>
      <View style={styles.panel}>
        <View style={styles.panelHeader}>
          <Text style={styles.panelTitle} translate>{showRegister ? 'Все заказы' : 'Активные заказы'}</Text>
          {canViewAllOrders && <Button title={showRegister ? 'Мои активные' : 'Все заказы'} size="md" variant="secondary"
            onPress={() => setShowAllOrders(!showRegister)} />}
        </View>
        {showRegister ? (
          <OrdersRegister scope="terminal" />
        ) : (
          <>
            {/* The order-type filter slides and can be dragged, like the order and radio channel tabs. */}
            {canCreateDelivery ? <SlidingTabs
              label="Тип заказа"
              items={[{ value: 'all', label: 'Все' } as const, ...TERMINAL_ORDER_TYPES].map(({ value, label }) => ({ key: value, label }))}
              value={typeFilter}
              onChange={setTypeFilter}
              pressed
              draggable
              style={styles.typeFilters}
              pillStyle={styles.typeFilterPill}
              itemStyle={(active) => [styles.typeFilter, active && styles.typeFilterActive]}
              textStyle={(active) => [styles.typeFilterText, active && styles.typeFilterTextActive]}
            /> : null}
            {orders.isLoading ? (
              <Loading />
            ) : sorted.length === 0 && !lastClosed ? (
              <EmptyState text="Активных заказов нет" />
            ) : (
              <FlatList
                key={`orders-${orderGrid.columns}`}
                numColumns={orderGrid.columns}
                columnWrapperStyle={orderGrid.columns > 1 ? { gap: 12 } : undefined}
                data={sorted}
                renderItem={renderOrder}
                keyExtractor={keyOrder}
                ListEmptyComponent={<Text style={styles.emptyText} translate>Активных заказов нет</Text>}
                ListFooterComponent={lastClosed ? <LastClosedOrder order={lastClosed} onOpen={openClosedOrder} /> : undefined}
                contentContainerStyle={[styles.list, wideOrders && styles.listWide]}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl refreshing={orders.isFetching} onRefresh={() => { void orders.refetch(); if (waiter) void lastClosedQ.refetch(); }} />
                }
                removeClippedSubviews
                initialNumToRender={8}
                maxToRenderPerBatch={6}
                windowSize={5}
              />
            )}
          </>
        )}
      </View>
      {menuRender ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <FastPressable style={StyleSheet.absoluteFill} onPress={closeMenu} />
          <Animated.View
            style={[
              actionSurface,
              {
                top: menuRender.top,
                left: menuRender.left,
              },
              menuStyle,
            ]}
          >
            {waiterOrderPermission(menuRender.order, 'edit', policies).allowed ? (
              <FastPressable
                onPress={() => editOrder(menuRender.order)}
                style={styles.menuItem}
              >
                <Text style={styles.menuItemText} translate>Редактировать заказ</Text>
              </FastPressable>
            ) : null}
            <FastPressable
              disabled={!canAttemptCancel(menuRender.order)}
              onPress={() => requestCancelOrder(menuRender.order)}
              style={[styles.menuItem, !canAttemptCancel(menuRender.order) && { opacity: 0.4 }]}
            >
              <Text style={[styles.menuItemText, styles.menuDanger]} translate>Отменить заказ</Text>
            </FastPressable>
          </Animated.View>
        </View>
      ) : null}
      {pendingCancel ? (
        <View pointerEvents="box-none" style={styles.undoOuter}>
          <View style={styles.undoCard}>
            <Image source={UNDO_ACTION_ICON} style={styles.undoIcon} resizeMode="contain" />

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.undoTitle} numberOfLines={1} translate>
                {displayOrderNumber(pendingCancel.order.orderNumber)} · {orderLocation(pendingCancel.order)} — отмена заказа
              </Text>
              <Text style={styles.undoSub} translate>
                Отменится через{' '}
                <Text style={styles.undoSeconds} translate>
                  {String(Math.max(0, Math.ceil((pendingCancel.deadline - now) / 1000))).padStart(2, '0')} сек
                </Text>
              </Text>
            </View>
            <FastPressable onPress={undoCancel} style={styles.undoBtn}>
              <Text style={styles.undoBtnText} translate>Вернуть</Text>
            </FastPressable>
          </View>
        </View>
      ) : null}
      <CancelOrderSheet
        order={cancelTarget}
        reason={cancelReason}
        other={cancelOther}
        submitting={cancel.isPending}
        onReasonChange={setCancelReason}
        onOtherChange={setCancelOther}
        onClose={() => setCancelTarget(null)}
        onConfirm={confirmCancelOrder}
      />
      <InsufficientPermissionsSheet visible={!!administratorTarget} pending={administratorCall.isPending}
        onClose={() => setAdministratorTarget(null)} onCall={() => {
          if (!administratorTarget) return;
          administratorCall.mutate(administratorTarget.id, {
            onSuccess: () => {
              setAdministratorTarget(null);
              push({ message: 'Администратор вызван', type: 'success', at: new Date().toISOString() });
            },
            onError: (e) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
          });
        }} />
    </SafeAreaView>
  );
}

function CancelOrderSheet({
  order,
  reason,
  other,
  submitting,
  onReasonChange,
  onOtherChange,
  onClose,
  onConfirm,
}: {
  order: Order | null;
  reason: string;
  other: string;
  submitting: boolean;
  onReasonChange: (value: string) => void;
  onOtherChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <BottomSheet
      visible={!!order}
      onClose={onClose}
      title="Отменить заказ?"
      panelStyle={{ maxWidth: 448 }}
      footer={
        <View style={styles.cancelFooter}>
          <Button title="Назад" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button title="Отменить заказ" variant="danger" fontWeight="600" loading={submitting} onPress={onConfirm} style={{ flex: 1 }} />
        </View>
      }
    >
      {order ? (
        <>
          <Text style={styles.cancelText}>
            {displayOrderNumber(order.orderNumber)} · {orderLocation(order)}
          </Text>
          <Text style={styles.cancelHint} translate>Заказ ещё не принят кухней, поэтому он будет отменён сразу.</Text>
        </>
      ) : null}
      <Text style={styles.cancelReasonTitle} translate>Причина</Text>
      <View style={styles.cancelReasonList}>
        {CANCEL_REASONS.map((item) => {
          const active = reason === item;
          return (
            <FastPressable
              key={item}
              onPress={() => onReasonChange(item)}
              style={[styles.cancelReasonRow, active && styles.cancelReasonRowActive]}
            >
              <View style={[styles.cancelRadio, active && styles.cancelRadioActive]}>
                {active ? <View style={styles.cancelRadioDot} /> : null}
              </View>
              <Text style={[styles.cancelReasonText, active && styles.cancelReasonTextActive]}>{item}</Text>
            </FastPressable>
          );
        })}
      </View>
      {reason === 'Другое' ? (
        <TextInput
          value={other}
          onChangeText={onOtherChange}
          placeholder="Укажите причину"
          placeholderTextColor={colors.textLight}
          style={styles.cancelInput}
        />
      ) : null}
    </BottomSheet>
  );
}

const OrderCard = memo(function OrderCard({
  order,
  menuOpen,
  claimPending,
  onOpen,
  onClaim,
  onToggleMenu,
}: {
  order: Order;
  menuOpen: boolean;
  claimPending: boolean;
  onOpen: (order: Order) => void;
  onClaim: (order: Order) => void;
  onToggleMenu: (anchor: { pageX: number; pageY: number; width: number; height: number }) => void;
}) {
  const mapColor = useThemeColor();
  const attention = order.requiresWaiterDecision || ['ready', 'rejected'].includes(order.status);
  const unclaimedQr = order.source === 'qr' && !order.waiter;
  const dotsRef = React.useRef<RNView>(null);

  return (
    <Card highlighted={attention || unclaimedQr} onPress={() => onOpen(order)} style={styles.orderCard}>
      <View style={styles.row}>
        <View style={styles.headLeft}>
          <View style={styles.titleRow}>
            <Text style={styles.orderNumber} numberOfLines={1}>{displayOrderNumber(order.orderNumber)}</Text>
            {unclaimedQr ? (
              <View style={styles.qrTag}>
                <Text style={styles.qrTagText}>QR</Text>
              </View>
            ) : null}
            <Text style={styles.tableText} numberOfLines={1} translate>
              {orderLocation(order)}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <PwaIcon name="clock" size={13} color={colors.textLight} strokeWidth={2} />
            <Text style={styles.metaText} translate>
              {timeHM(order.createdAt)} · {order.items.length} поз.
            </Text>
          </View>
        </View>

        <View style={styles.headRight}>
          <OrderBadge status={order.status} source={order.source} />
          {unclaimedQr ? (
            <FastPressable
              disabled={claimPending}
              onPress={(event) => {
                event.stopPropagation();
                onClaim(order);
              }}
              style={[styles.claimBtn, claimPending && { opacity: 0.6 }]}
            >
              <Text style={styles.claimText} translate>{claimPending ? 'Берём...' : 'Взять'}</Text>
            </FastPressable>
          ) : null}
          <Text style={styles.money}>{money(order.finalAmount)}</Text>
        </View>

        {!unclaimedQr ? (
          <FastPressable
            ref={dotsRef}
            accessibilityRole="button"
            accessibilityLabel="Действия с заказом"
            onPress={(event) => {
              event.stopPropagation();
              dotsRef.current?.measureInWindow?.((pageX: number, pageY: number, width: number, height: number) => {
                onToggleMenu({ pageX, pageY, width, height });
              });
            }}
            hitSlop={12}
            style={styles.dots}
          >
            {/* PWA OrdersList: a 4×16 three-dot glyph (r 1.6, 6px apart). */}
            <Svg width={4} height={16} viewBox="0 0 4 16"><Circle cx={2} cy={2} r={1.6} fill={mapColor(colors.textLight)} />
              <Circle cx={2} cy={8} r={1.6} fill={mapColor(colors.textLight)} /><Circle cx={2} cy={14} r={1.6} fill={mapColor(colors.textLight)} /></Svg>
          </FastPressable>
        ) : null}
      </View>
    </Card>
  );
}, (prev, next) =>
  prev.order === next.order &&
  prev.menuOpen === next.menuOpen &&
  prev.claimPending === next.claimPending
);

/** PWA OrdersList: последний закрытый заказ официанта под активными — упаковать, заявка на статус или возврат. */
function LastClosedOrder({ order, onOpen }: { order: Order; onOpen: (order: Order) => void }) {
  const t = useT();
  return (
    <View style={styles.lastClosed} accessibilityLabel={t('Последний закрытый заказ')}>
      <Text style={styles.lastClosedTitle} translate>Последний закрытый заказ</Text>
      <Card onPress={() => onOpen(order)} style={styles.orderCard}>
        <View style={styles.row}>
          <View style={styles.headLeft}>
            <View style={styles.titleRow}>
              <Text style={styles.orderNumber} numberOfLines={1}>{displayOrderNumber(order.orderNumber)}</Text>
              <Text style={styles.tableText} numberOfLines={1} translate>{orderLocation(order)}</Text>
            </View>
            <View style={styles.metaRow}>
              <PwaIcon name="clock" size={13} color={colors.textLight} strokeWidth={2} />
              <Text style={styles.metaText}>
                {t('Оплачен')} {timeHM(order.closedAt ?? order.createdAt)} · {order.items.length} {t('поз')}.
              </Text>
            </View>
          </View>
          <View style={styles.headRight}>
            <OrderBadge status={order.status} source={order.source} />
            <Text style={styles.money}>{money(order.finalAmount)}</Text>
          </View>
        </View>
      </Card>
    </View>
  );
}

/** PWA OrderActionsMenu: отменить можно только незавершённый заказ с действующими позициями. */
function canAttemptCancel(order: Order) {
  return !['paid', 'cancelled', 'rejected'].includes(order.status)
    && order.items.some((item) => !['cancelled', 'rejected'].includes(item.status));
}

const styles = StyleSheet.create({
  typeFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: 6, marginBottom: spacing.md },
  typeFilter: {
    borderRadius: 8, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  typeFilterActive: { borderColor: 'transparent', backgroundColor: 'transparent' },
  typeFilterPill: { borderRadius: 8, backgroundColor: colors.primary },
  typeFilterText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  typeFilterTextActive: { color: colors.white },
  safe: { flex: 1, backgroundColor: colors.white },
  panel: { flex: 1, paddingHorizontal: spacing.sm, paddingTop: 10 },
  panelHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  panelTitle: { flexShrink: 1, fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  list: { gap: spacing.md, paddingHorizontal: 6, paddingBottom: spacing.lg },
  emptyText: { paddingVertical: 48, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  // PWA: section pt-1, заголовок mb-2 text-xs font-semibold uppercase tracking-wide text-muted.
  lastClosed: { paddingTop: 4 },
  lastClosedTitle: { marginBottom: spacing.sm, fontSize: 12, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.textMuted },
  listWide: { width: '100%', maxWidth: 768, alignSelf: 'center' },
  orderItem: { width: '100%' },
  orderCard: { paddingHorizontal: spacing.lg, paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.md, minHeight: 48 },
  headLeft: { flex: 1, minWidth: 0, justifyContent: 'space-between', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  orderNumber: { flexShrink: 0, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  qrTag: { backgroundColor: colors.primarySoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  qrTagText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  tableText: { flexShrink: 1, minWidth: 0, fontSize: 14, color: colors.textMuted },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, color: colors.textLight },
  headRight: { flexShrink: 0, alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  money: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
  dots: {
    width: 24,
    alignSelf: 'center',
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -6,
    borderRadius: 8,
  },
  claimBtn: {
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  claimText: { fontSize: fontSize.xs, fontWeight: '600', color: colors.white },
  actionsMenuOverlay: {
    position: 'absolute',
    width: 208,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingVertical: 4,
    zIndex: 100,
    ...softShadow,
  },
  menuItem: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  menuItemText: { fontSize: fontSize.sm, color: colors.textPrimary },
  menuDanger: { color: colors.danger },
  undoOuter: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.lg,
    alignItems: 'center',
  },
  undoCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  undoIcon: {
    width: 48,
    height: 48,
  },
  undoTitle: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  undoSub: { marginTop: 2, fontSize: fontSize.sm, color: colors.textMuted },
  undoSeconds: { fontWeight: '600', color: colors.danger },
  undoBtn: {
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  undoBtnText: { color: colors.primary, fontSize: fontSize.sm, fontWeight: '700' },
  cancelFooter: { flexDirection: 'row', gap: spacing.sm },
  // PWA CancelOrderModal: order line mb-1 text-sm muted, hint mb-4 text-sm secondary, «Причина» mb-2 font-medium.
  cancelText: { marginBottom: 4, fontSize: fontSize.sm, color: colors.textMuted },
  cancelHint: { fontSize: fontSize.sm, color: colors.textSecondary },
  cancelReasonTitle: { marginTop: 16, marginBottom: spacing.sm, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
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
  cancelInput: {
    height: 44,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    fontSize: fontSize.base,
    color: colors.textPrimary,
  },
});
