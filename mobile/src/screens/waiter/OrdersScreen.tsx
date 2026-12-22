import { OrdersScreen as OrdersRegister } from '@/screens/admin/OrdersScreen';
import { TERMINAL_ORDER_TYPES, orderType, type TerminalOrderType } from './orderRules';
import { FlatList, RefreshControl, View, SafeAreaView } from '@/components/themed';
import React, { memo } from 'react';
import { StyleSheet, useWindowDimensions, type ViewInstance as RNView } from 'react-native';
import { Text } from '@/components/typography';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useNavigation } from '@react-navigation/native';
import { FastPressable } from '@/components/FastPressable';
import { Button, Card, EmptyState, Loading } from '@/components/ui';
import { popTiming } from '@/components/motion';
import { PwaIcon } from '@/components/PwaIcon';
import { OrderBadge } from '@/components/StatusBadge';
import { colors, fontSize, softShadow, spacing, useThemeColor, useThemedStyle } from '@/theme';
import Svg, { Circle } from 'react-native-svg';
import { useActiveOrders, useClaimQrOrder, useLastClosedOrder } from '@/services/api/waiter';
import { useQueryClient } from '@tanstack/react-query';
import { orderCartDestination, useCart } from '@/store/cart';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { usePublicSettings } from '@/services/api/settings';
import { waiterOrderPermission } from '@/lib/order-permissions';
import { apiError } from '@/lib/api';
import { useTerminalUi } from '@/store/terminal';
import { useAuth } from '@/store/auth';
import type { Order } from '@/types';
import { useOrderCancellation } from './orderCancellation';
import { orderLocation } from './orderRules';
import { useStartOrderEdit } from './useStartOrderEdit';
import { SlidingTabs } from '@/components/SlidingTabs';
import { useT } from '@/lib/i18n';
import { tableLabel } from '@/utils/floorPlan';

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
  const selectTable = useCart((s) => s.selectTable);
  const { canAction } = usePermissions();
  const canViewAllOrders = canAction('viewAllOrders');
  const canCreateDelivery = canAction('createDeliveryOrders');
  const startOrderEdit = useStartOrderEdit();
  const push = useNotifications((s) => s.push);
  const claimQr = useClaimQrOrder();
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
  const cancellation = useOrderCancellation();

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

  /** PWA openExistingOrder: the order's table becomes the one being served, so «Меню» adds to this order. */
  const openOrder = React.useCallback((order: Order) => {
    selectTable(orderCartDestination(order), order.id);
    navigation.navigate('OrderDetail', { orderId: order.id });
  }, [navigation, selectTable]);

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
    if (await startOrderEdit(order)) navigateToMenu();
  }, [closeMenu, navigateToMenu, startOrderEdit]);

  const requestCancelOrder = React.useCallback((order: Order) => {
    closeMenu();
    cancellation.requestCancelOrder(order);
  }, [cancellation.requestCancelOrder, closeMenu]);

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
      {cancellation.node}
    </SafeAreaView>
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
});
