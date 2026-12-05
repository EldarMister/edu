import { ORDER_TYPES } from '@/screens/waiter/orderRules';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ActivityIndicator, View } from '@/components/themed';
import React, { useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, StyleSheet, useWindowDimensions, type ScrollView, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { OrderStatusBadges } from '@/components/StatusBadge';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { colors, fontSize, radius, spacing } from '@/theme';
import { apiError } from '@/lib/api';
import { useT, type TFunc } from '@/lib/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useCanManageOrderRefunds } from '@/features/refunds/api';
import { useNotifications } from '@/store/notifications';
import { displayOrderNumber, hallSuffix, money, paymentCell } from '@/utils/format';
import {
  ordersWorkbookUrl,
  useAdminOrdersInfinite,
  useCancelOrder,
  useOrdersSummary,
  useOrderWaiters,
  useUpdateOrderStatus,
  useAdminOrderDetails,
  type OrdersFilter,
} from '@/services/api/admin';
import type { AdminOrdersFilter } from '@/navigation/types';
import type { Order, OrderStatus } from '@/types';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { OrderDetailsModal } from './OrderDetailsModal';
import { CancelOrderModal } from './CancelOrderModal';
import { AdminIcon } from './adminIcons';
import { ColumnCheckbox, ColumnMenu, ReorderableColumnMenu } from './ColumnPopover';
import { ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';
import { ToolButton, WorkspaceHeaderActions } from './WorkspaceHeader';
import { shareWarehouseWorkbook } from './WarehouseWorkbook';

/** Заказ можно отменить, пока он не оплачен/не отменён/не отклонён. */
const CANCELLABLE = new Set<OrderStatus>([
  'draft', 'sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready',
  'picked_up', 'served', 'waiting_payment', 'partially_rejected',
]);

const STATUS_OPTIONS = [
  { value: 'all', label: 'Все статусы' },
  { value: 'paid', label: 'Оплачен' },
  { value: 'active', label: 'Не оплачен' },
  { value: 'cancelled', label: 'Отменён' },
];
const PAYMENT_OPTIONS = [
  { value: '', label: 'Все способы оплаты' },
  { value: 'cash', label: 'Наличные' },
  { value: 'qr', label: 'QR' },
  { value: 'mixed', label: 'Смешанная' },
  { value: 'card', label: 'Карта' },
];
const COMMENT_OPTIONS = [
  { value: '', label: 'Комментарии' },
  { value: 'with', label: 'С комментарием' },
  { value: 'without', label: 'Без комментария' },
];
type OrderSort = 'default' | 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
const SORT_OPTIONS: { value: OrderSort; label: string }[] = [
  { value: 'default', label: 'По умолчанию' },
  { value: 'date_desc', label: 'Дата: новые → старые' },
  { value: 'date_asc', label: 'Дата: старые → новые' },
  { value: 'amount_desc', label: 'Сумма: больше → меньше' },
  { value: 'amount_asc', label: 'Сумма: меньше → больше' },
];
const MANUAL_STATUS_OPTIONS: { value: OrderStatus; label: string }[] = [
  { value: 'sent_to_kitchen', label: 'Активный' },
  { value: 'accepted_by_kitchen', label: 'Принят кухней' },
  { value: 'cooking', label: 'Готовится' },
  { value: 'ready', label: 'Готов' },
  { value: 'picked_up', label: 'Забран' },
  { value: 'served', label: 'Подан гостям' },
  { value: 'waiting_payment', label: 'Ожидает оплаты' },
  { value: 'cancelled', label: 'Отменён' },
];

type OrderFilterKey = 'period' | 'status' | 'type' | 'payment' | 'waiter' | 'comments' | 'sort';
const DEFAULT_FILTERS: OrderFilterKey[] = ['period', 'status'];
const FILTER_LABELS: Record<OrderFilterKey, string> = {
  period: 'Период', status: 'Статус заказа', type: 'Тип заказа', payment: 'Способ оплаты', waiter: 'Официант',
  comments: 'Комментарии к чекам', sort: 'Сортировка',
};

// PWA OrdersTable columns: widths and default visibility (the comment column is opt-in).
const ORDER_COLUMNS = {
  number: { label: '№ заказа', width: 92 },
  date: { label: 'Дата и время', width: 156 },
  table: { label: 'Стол', width: 122 },
  waiter: { label: 'Официант', width: 128 },
  amount: { label: 'Сумма', width: 104 },
  status: { label: 'Статус заказа', width: 198 },
  payment: { label: 'Способ оплаты', width: 164 },
  comment: { label: 'Комментарий', width: 220 },
  actions: { label: 'Действия', width: 100 },
} as const;
type OrderColumn = keyof typeof ORDER_COLUMNS;
const AVAILABLE_COLUMNS = Object.keys(ORDER_COLUMNS) as OrderColumn[];
const DEFAULT_COLUMNS = AVAILABLE_COLUMNS.filter((key) => key !== 'comment');

const businessDateTime = (value: string) => {
  const { date, time } = warehouseLocalTime(value);
  return date ? `${date.split('-').reverse().join('.')}, ${time}` : '—';
};

function orderPlaceLabel(order: Pick<Order, 'source' | 'table'>, t: TFunc) {
  return order.source === 'delivery' || order.source === 'pickup' ? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка')
    : `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}`;
}

function sortRequest(sort: OrderSort): Pick<OrdersFilter, 'sort' | 'sortDirection'> {
  if (sort.startsWith('date')) return { sort: 'date', sortDirection: sort.endsWith('_asc') ? 'asc' : 'desc' };
  if (sort.startsWith('amount')) return { sort: 'amount', sortDirection: sort.endsWith('_asc') ? 'asc' : 'desc' };
  return { sort: 'default' };
}

/** Заказы (владелец/админ) — порт PWA OrdersPage с тулбаром фильтров, столбцами и экспортом чеков. */
export function OrdersScreen({ initialOrderId, initialFilter, scope = 'admin' }: {
  initialOrderId?: string;
  initialFilter?: AdminOrdersFilter;
  scope?: 'admin' | 'terminal';
} = {}) {
  const t = useT();
  const readOnly = scope === 'terminal';
  const { width } = useWindowDimensions();
  const compactFilters = width <= 480;
  const today = React.useMemo(() => warehouseLocalTime().date, []);
  const [tab, setTab] = useState(initialFilter?.tab ?? 'all');
  const [paymentMethod, setPaymentMethod] = useState(initialFilter?.paymentMethod ?? '');
  const [orderType, setOrderType] = useState('');
  const [comments, setComments] = useState<'' | 'with' | 'without'>('');
  const [waiterId, setWaiterId] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OrderSort>('default');
  const [period, setPeriod] = useState<ReportPeriodPreset>(initialFilter?.from ? 'custom' : 'all');
  const [custom, setCustom] = useState({ from: initialFilter?.from ?? '', to: initialFilter?.to ?? '' });
  React.useEffect(() => {
    if (!initialFilter) return;
    setTab(initialFilter.tab ?? 'all');
    setPaymentMethod(initialFilter.paymentMethod ?? '');
    if (initialFilter.from) {
      setPeriod('custom');
      setCustom({ from: initialFilter.from, to: initialFilter.to ?? initialFilter.from });
    }
  }, [initialFilter]);
  const byClose = tab === 'paid';
  const showTenderRevenue = paymentMethod !== '' && paymentMethod !== 'mixed';
  const range = reportPeriodRange(period, today, custom.from || reportPeriodRange('month', today).dateFrom, custom.to || today);

  const columnOptions = readOnly ? AVAILABLE_COLUMNS.filter((key) => key !== 'actions') : AVAILABLE_COLUMNS;
  const defaultColumns = readOnly ? DEFAULT_COLUMNS.filter((key) => key !== 'actions') : DEFAULT_COLUMNS;
  const [savedColumns, saveColumns] = useColumnPreference<OrderColumn>(scope + '-orders-columns', defaultColumns);
  const visibleColumns = [...new Set([columnOptions[0], ...savedColumns])].filter((key) => columnOptions.includes(key));
  const tableWidth = visibleColumns.reduce((total, key) => total + ORDER_COLUMNS[key].width, 0);
  const available = width - 2 * (width >= 1024 ? spacing.xl : spacing.lg) - 2;
  const scale = tableWidth < available ? available / tableWidth : 1;
  const [shownFilters, saveShownFilters] = useColumnPreference<OrderFilterKey>(scope + '-orders-filters', DEFAULT_FILTERS);

  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [detailId, setDetailId] = useState<string | null>(initialOrderId ?? null);
  React.useEffect(() => { if (initialOrderId) setDetailId(initialOrderId); }, [initialOrderId]);
  const details = useAdminOrderDetails(detailId ?? detailsOrder?.id ?? null, scope);
  const [statusTarget, setStatusTarget] = useState<Order | null>(null);
  const [manualStatus, setManualStatus] = useState<OrderStatus>('served');
  const [manualReason, setManualReason] = useState('');
  const [exportOpen, setExportOpen] = useState(false);

  const push = useNotifications((s) => s.push);
  const { canAction, canEditSection, canOwnerOperation } = usePermissions();
  const canEditOrders = !readOnly && canEditSection('orders');
  const canCancelOrders = canEditOrders && canOwnerOperation('cancelOrders');
  const canManageRefunds = useCanManageOrderRefunds();
  const cancelOrder = useCancelOrder();
  const updateStatus = useUpdateOrderStatus();

  const waiters = useOrderWaiters(scope);
  const waiterOptions = [
    { value: '', label: 'Все официанты' },
    ...(waiters.data ?? []).map((w) => ({ value: w.id, label: w.name, translate: false })),
  ];

  const filters = {
    tab, search, paymentMethod, waiterId, orderType: ORDER_TYPES.find(({ value }) => value === orderType)?.value,
    comments: comments || undefined, ...range, ...(byClose ? { dateField: 'closed' as const } : {}),
  };
  const listFilters = { ...filters, ...sortRequest(sort) };
  const ordersQ = useAdminOrdersInfinite(listFilters, scope);
  const summaryQ = useOrdersSummary(filters, scope);
  const items = ordersQ.data?.pages.flatMap((p) => p.items) ?? [];
  const ordersError = ordersQ.isError ? apiError(ordersQ.error) : null;
  const s = summaryQ.data;
  const placeholder = summaryQ.isPending ? '…' : '—';
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = ordersQ;

  const filterStyle = (preferredWidth: number): ViewStyle => ({
    ...styles.control, width: compactFilters ? '100%' : width <= 800 ? Math.min(preferredWidth, 190) : preferredWidth,
  });
  const filterControls: { key: OrderFilterKey; active: boolean; control: React.ReactNode }[] = [
    { key: 'period', active: period !== 'all', control: <ReportPeriodFilter preset={period} today={today} range={range}
      label={byClose ? 'Дата закрытия' : 'Период'} allCaption="За всё время" onPreset={setPeriod}
      onRange={(from, to) => { setCustom({ from, to }); setPeriod('custom'); }} /> },
    { key: 'status', active: tab !== 'all', control: <Select textStyle={styles.controlText} style={filterStyle(158)} title="Статус заказа"
      value={tab} onChange={setTab} options={STATUS_OPTIONS} /> },
    { key: 'type', active: !!orderType, control: <Select textStyle={styles.controlText} style={filterStyle(190)} title="Тип заказа"
      value={orderType} onChange={setOrderType} options={[{ value: '', label: 'Все типы заказов' }, ...ORDER_TYPES]} /> },
    { key: 'payment', active: !!paymentMethod, control: <Select textStyle={styles.controlText} style={filterStyle(220)} title="Способ оплаты"
      value={paymentMethod} onChange={setPaymentMethod} options={PAYMENT_OPTIONS} /> },
    { key: 'waiter', active: !!waiterId, control: <Select textStyle={styles.controlText} style={filterStyle(188)} title="Официант"
      value={waiterId} onChange={setWaiterId} options={waiterOptions} /> },
    { key: 'comments', active: !!comments, control: <Select textStyle={styles.controlText} style={filterStyle(176)} title="Комментарии к чекам"
      value={comments} onChange={(value) => setComments(value as typeof comments)} options={COMMENT_OPTIONS} /> },
    { key: 'sort', active: sort !== 'default', control: <Select textStyle={styles.controlText} style={filterStyle(177)} title="Сортировка"
      value={sort} onChange={setSort} options={SORT_OPTIONS} /> },
  ];
  // A filter stays visible while it narrows the list, like PWA FilterVisibility.
  const visibleFilters = filterControls.filter(({ key, active }) => active || shownFilters.includes(key));
  function clearFilter(key: OrderFilterKey) {
    if (key === 'period') { setPeriod('all'); setCustom({ from: '', to: '' }); }
    if (key === 'status') setTab('all');
    if (key === 'type') setOrderType('');
    if (key === 'payment') setPaymentMethod('');
    if (key === 'waiter') setWaiterId('');
    if (key === 'comments') setComments('');
    if (key === 'sort') setSort('default');
  }

  const confirmCancel = async (reason: string) => {
    if (!cancelTarget || !canCancelOrders) return;
    try {
      await cancelOrder.mutateAsync({ orderId: cancelTarget.id, reason });
      push({ message: 'Заказ отменён', type: 'danger', at: new Date().toISOString() });
      setCancelTarget(null);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  const openStatusEditor = (order: Order) => {
    setStatusTarget(order);
    setManualStatus(order.status === 'paid' || order.status === 'rejected' ? 'waiting_payment' : order.status);
    setManualReason('');
  };

  const confirmStatusChange = async () => {
    if (!statusTarget || !canEditOrders || (manualStatus === 'cancelled' && !canCancelOrders)) return;
    try {
      await updateStatus.mutateAsync({ orderId: statusTarget.id, status: manualStatus, reason: manualReason.trim() || undefined });
      push({ message: 'Статус заказа изменён', type: 'success', at: new Date().toISOString() });
      setStatusTarget(null);
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 400) {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }
  };

  const headerScroll = React.useRef<ScrollView>(null);
  const rowsScroll = React.useRef<ScrollView>(null);
  const horizontalDriver = React.useRef<'header' | 'rows'>('rows');
  const syncColumns = (source: 'header' | 'rows', event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (horizontalDriver.current !== source) return;
    const target = source === 'header' ? rowsScroll : headerScroll;
    target.current?.scrollTo({ x: event.nativeEvent.contentOffset.x, animated: false });
  };
  const showColumns = !ordersQ.isLoading && !ordersError && items.length > 0;
  const gridWidth = tableWidth * scale;

  return (
    <>
      <WorkspaceHeaderActions>
        <ReorderableColumnMenu columns={visibleColumns} available={columnOptions} defaults={defaultColumns}
          label={(key) => ORDER_COLUMNS[key].label} onChange={saveColumns} />
        {!readOnly && canAction('exportReports') ? <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт"
          disabled={!items.length || !!ordersError} onPress={() => setExportOpen(true)} /> : null}
      </WorkspaceHeaderActions>
      <SheetScrollView style={styles.page} contentContainerStyle={[styles.pageContent, width >= 1024 && { padding: spacing.xl }]}
        stickyHeaderIndices={showColumns ? [2] : undefined}
        showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled">
        <View style={[styles.summary, width <= 800 && styles.summaryNarrow]} accessibilityState={{ busy: summaryQ.isPending }}>
          <Sum label="Всего заказов" value={s ? String(s.total) : placeholder} />
          <Sep narrow={width <= 800} />
          <Sum label="Оплачено" value={s ? String(s.paid) : placeholder} />
          <Sep narrow={width <= 800} />
          <Sum label="Не оплачено" value={s ? String(s.unpaid) : placeholder} />
          <Sep narrow={width <= 800} />
          <Sum label="Отменено" value={s ? String(s.cancelled) : placeholder} />
          <Sep narrow={width <= 800} />
          <Sum label={showTenderRevenue ? 'Выручка по чекам' : 'Выручка'} value={s ? money(s.revenue) : placeholder} />
          {showTenderRevenue ? <>
            <Sep narrow={width <= 800} />
            <Sum label="По выбранному способу оплаты" value={s?.tenderRevenue != null ? money(s.tenderRevenue) : placeholder} />
          </> : null}
        </View>

        <AnchoredSelectScope>
        <View style={styles.filters}>
          <ColumnMenu title="Отображать фильтры" align="start" onReset={() => {
            saveShownFilters(DEFAULT_FILTERS);
            filterControls.forEach(({ key, active }) => { if (active && !DEFAULT_FILTERS.includes(key)) clearFilter(key); });
          }} trigger={(open, expanded) => <FastPressable onPress={open} accessibilityRole="button" accessibilityLabel="Отображать фильтры"
            accessibilityState={{ expanded }} style={[styles.filterTrigger, expanded && styles.filterTriggerOpen]}>
            <AdminIcon name="sliders" size={20} color={colors.textPrimary} />
          </FastPressable>}>
            {filterControls.map(({ key, active }) => <ColumnCheckbox key={key} checked={active || shownFilters.includes(key)}
              onChange={(checked) => {
                saveShownFilters(filterControls.filter((filter) => filter.key === key ? checked : shownFilters.includes(filter.key)).map((filter) => filter.key));
                if (!checked && active) clearFilter(key);
              }}>{FILTER_LABELS[key]}</ColumnCheckbox>)}
          </ColumnMenu>
          {visibleFilters.map(({ key, control }) => compactFilters
            ? <View key={key} style={styles.compactFilter}>{control}</View>
            : <React.Fragment key={key}>{control}</React.Fragment>)}
          <View style={[styles.searchWrap, compactFilters && styles.searchFull]}>
            <PwaIcon name="search" size={18} color="#64799E" />
            <TextInput style={styles.search} placeholder={t('Номер чека, блюдо или сотрудник')} placeholderTextColor="#93A3BE"
              accessibilityLabel={t('Поиск по заказам')} value={search} onChangeText={setSearch} />
            {search ? <FastPressable accessibilityLabel="Очистить поиск" onPress={() => setSearch('')} style={styles.searchClear}>
              <AdminIcon name="x" size={16} color={colors.textMuted} />
            </FastPressable> : null}
          </View>
        </View>
        </AnchoredSelectScope>

        {showColumns ? <View style={styles.stickyTableHeader}>
          <SheetScrollView ref={headerScroll} horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16} onScrollBeginDrag={() => { horizontalDriver.current = 'header'; }}
            onScroll={(event) => syncColumns('header', event)}>
            <View style={[styles.thead, { width: gridWidth }]}>
              {visibleColumns.map((key) => <Text key={key} translate numberOfLines={1}
                style={[styles.th, key === 'amount' && styles.right, key === 'actions' && styles.centerText,
                  key === 'number' && styles.firstCell, { width: ORDER_COLUMNS[key].width * scale }]}>
                {key === 'date' && byClose ? 'Дата закрытия' : ORDER_COLUMNS[key].label}
              </Text>)}
            </View>
          </SheetScrollView>
        </View> : null}

        <View style={[styles.tableCard, showColumns && styles.tableCardWithHeader]}>
          {ordersQ.isLoading ? (
            <AdminLoadingSkeleton />
          ) : ordersError ? (
            <View style={styles.center}>
              <Text style={styles.errTitle} translate>Не удалось загрузить заказы</Text>
              <Text style={styles.errSub}>{ordersError}</Text>
            </View>
          ) : items.length === 0 ? (
            <Text style={styles.empty} translate>Заказы не найдены</Text>
          ) : (
            <SheetScrollView ref={rowsScroll} horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16} onScrollBeginDrag={() => { horizontalDriver.current = 'rows'; }}
              onScroll={(event) => syncColumns('rows', event)}>
              <View style={{ width: gridWidth }} accessibilityLabel={t('Заказы')}>
                {items.map((order, index) => <OrderRow key={order.id} order={order} columns={visibleColumns} scale={scale} byClose={byClose}
                  last={index === items.length - 1}
                  onOpen={() => { setDetailsOrder(order); setDetailId(order.id); }}
                  onEdit={canEditOrders && order.status !== 'paid' ? () => openStatusEditor(order) : undefined}
                  onCancel={canCancelOrders && CANCELLABLE.has(order.status) ? () => setCancelTarget(order) : undefined} />)}
              </View>
            </SheetScrollView>
          )}
          {items.length > 0 && isFetchingNextPage ? (
            <View style={styles.footerLoad}><ActivityIndicator color={colors.primary} /></View>
          ) : items.length > 0 && !hasNextPage ? (
            <Text style={styles.footerDone} translate>Все заказы загружены</Text>
          ) : null}
        </View>
      </SheetScrollView>

      <CancelOrderModal
        visible={!!cancelTarget}
        orderLabel={cancelTarget ? `${t('Заказ')} ${displayOrderNumber(cancelTarget.orderNumber)} · ${orderPlaceLabel(cancelTarget, t)} · ${money(cancelTarget.finalAmount)}` : ''}
        submitting={cancelOrder.isPending}
        onClose={() => setCancelTarget(null)}
        onConfirm={confirmCancel}
      />
      <StatusEditorModal
        order={statusTarget}
        value={manualStatus}
        reason={manualReason}
        submitting={updateStatus.isPending}
        canCancelOrders={canCancelOrders}
        onValueChange={setManualStatus}
        onReasonChange={setManualReason}
        onClose={() => setStatusTarget(null)}
        onConfirm={confirmStatusChange}
      />
      <OrdersExportSheet visible={exportOpen} filters={listFilters} disabled={!items.length || !!ordersError} onClose={() => setExportOpen(false)} />
      <OrderDetailsModal order={details.data ?? detailsOrder} onOrderChange={setDetailsOrder} allowItemCancellation={canEditOrders && canOwnerOperation('cancelItems')}
        readOnly={readOnly} allowRefunds={!readOnly && canManageRefunds && !!details.data} onClose={() => { setDetailsOrder(null); setDetailId(null); }} />
    </>
  );
}

function OrderRow({ order, columns, scale, byClose, last, onOpen, onEdit, onCancel }: {
  order: Order;
  columns: OrderColumn[];
  scale: number;
  byClose: boolean;
  last: boolean;
  onOpen: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const date = byClose ? order.closedAt : order.createdAt;
  const offsite = order.source === 'delivery' || order.source === 'pickup';
  const text = (key: OrderColumn, value: string, strong = false) => <Text key={key}
    numberOfLines={key === 'table' || key === 'waiter' || key === 'payment' ? undefined : 1}
    style={[styles.td, strong && styles.tdStrong, key === 'amount' && styles.right, key === 'number' && styles.firstCell,
      { width: ORDER_COLUMNS[key].width * scale }]}>{value}</Text>;
  return (
    <FastPressable onPress={onOpen} style={[styles.tr, last && styles.trLast]} accessibilityRole="button"
      accessibilityLabel={`${t('Заказ')} ${displayOrderNumber(order.orderNumber)}`}>
      {columns.map((key) => {
        const width = ORDER_COLUMNS[key].width * scale;
        if (key === 'number') return text(key, displayOrderNumber(order.orderNumber), true);
        if (key === 'date') return text(key, date ? businessDateTime(date) : '—');
        if (key === 'table') return offsite ? <View key={key} style={[styles.tdCell, { width }]}>
          <View style={styles.offsiteChip}><Text style={styles.offsiteText} translate>{order.source === 'pickup' ? 'Самовывоз' : 'Доставка'}</Text></View>
        </View> : text(key, orderPlaceLabel(order, t));
        if (key === 'waiter') return text(key, order.waiter?.name ?? (order.source === 'delivery' ? t('Онлайн-заказ') : 'QR menu'));
        if (key === 'amount') return text(key, money(order.finalAmount), true);
        if (key === 'payment') return text(key, paymentCell(order, t));
        if (key === 'comment') return text(key, order.comment || '—');
        if (key === 'status') return <View key={key} style={[styles.tdCell, { width, paddingLeft: 16 }]}>
          <OrderStatusBadges order={order} size="table" align="start" />
        </View>;
        return <View key={key} style={[styles.tdCell, styles.tdActions, { width }]}>
          {onEdit ? <FastPressable onPress={onEdit} hitSlop={4} style={styles.rowEdit} accessibilityLabel="Изменить статус">
            <AdminIcon name="edit" size={16} color={colors.textMuted} />
          </FastPressable> : null}
          {onCancel ? <FastPressable onPress={onCancel} hitSlop={4} style={styles.rowAction} accessibilityLabel="Отменить">
            <AdminIcon name="x" size={16} color="#62789C" />
          </FastPressable> : null}
        </View>;
      })}
    </FastPressable>
  );
}

/** PWA OrdersExportButton dialog: XLSX of every filtered check, optionally with its lines. */
function OrdersExportSheet({ visible, filters, disabled, onClose }: {
  visible: boolean; filters: Partial<OrdersFilter>; disabled: boolean; onClose: () => void;
}) {
  const t = useT();
  const [details, setDetails] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = React.useRef(false);
  React.useEffect(() => { if (visible) { setDetails(false); setError(''); } }, [visible]);
  async function download() {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError('');
    try {
      await shareWarehouseWorkbook({ url: ordersWorkbookUrl(filters, details), filename: 'Чеки.xlsx' });
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  const close = () => { if (!inFlight.current) onClose(); };
  return <BottomSheet modal={448} visible={visible} onClose={close} title="Экспорт чеков" footer={<View style={styles.footer}>
    <Button title="Отмена" variant="secondary" size="md" disabled={pending} onPress={close} />
    <Button title={pending ? 'Выгрузка…' : 'Выгрузить XLSX'} icon="export" size="md" disabled={pending || disabled} onPress={() => void download()} />
  </View>}>
    <View style={{ gap: spacing.md }}>
      <ColumnCheckbox checked={details} disabled={pending} onChange={setDetails}>С позициями чеков</ColumnCheckbox>
      <Text style={styles.exportNote}>{t('В Excel попадут все чеки по выбранным фильтрам.')}</Text>
      {error ? <Text style={styles.errSub} accessibilityRole="alert">{error}</Text> : null}
    </View>
  </BottomSheet>;
}

function StatusEditorModal({
  order, value, reason, submitting, canCancelOrders, onValueChange, onReasonChange, onClose, onConfirm,
}: {
  order: Order | null;
  value: OrderStatus;
  reason: string;
  submitting: boolean;
  canCancelOrders: boolean;
  onValueChange: (v: OrderStatus) => void;
  onReasonChange: (v: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  if (!order) return null;
  return (
    <BottomSheet modal={448} dialogFrom={0}
      visible={!!order}
      onClose={onClose}
      title="Изменить статус заказа"
      footer={
        <View style={styles.footer}>
          <Button title="Отмена" variant="secondary" size="md" onPress={onClose} disabled={submitting} />
          <Button title="Сохранить" size="md" loading={submitting}
            disabled={order.status === value || (value === 'cancelled' && !canCancelOrders)} onPress={onConfirm} />
        </View>
      }
    >
      <Text style={styles.editorSub}>{displayOrderNumber(order.orderNumber)} · {orderPlaceLabel(order, t)}</Text>
      <View style={{ gap: spacing.md, marginTop: spacing.md }}>
        <Select value={value} onChange={(v) => onValueChange(v as OrderStatus)} style={styles.control}
          options={MANUAL_STATUS_OPTIONS.filter((option) => option.value !== 'cancelled' || canCancelOrders)} title="Статус" />
        <TextInput
          style={styles.textarea}
          placeholder={t('Причина изменения')}
          placeholderTextColor={colors.textLight}
          value={reason}
          onChangeText={onReasonChange}
          maxLength={240}
          multiline
        />
        {order.status === 'cancelled' && value !== 'cancelled' ? (
          <Text style={styles.restoreNote} translate>Отменённые позиции будут восстановлены в выбранный статус.</Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  const t = useT();
  return <Text style={styles.sumText}>{t(label)}: <Text style={styles.sumValue}>{value}</Text></Text>;
}
function Sep({ narrow }: { narrow: boolean }) {
  return narrow ? null : <View style={styles.sumSep} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  pageContent: { padding: spacing.lg, paddingBottom: spacing.xxl },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 15, rowGap: 7, minHeight: 56, paddingVertical: 12,
    paddingHorizontal: 19, borderWidth: 1, borderColor: '#E8EEF7', borderRadius: 15, backgroundColor: colors.white,
    shadowColor: '#1A3768', shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  summaryNarrow: { columnGap: 10, rowGap: 6 },
  sumText: { fontSize: 15, color: '#536686' },
  sumValue: { fontWeight: '600', color: '#162445' },
  sumSep: { width: 1, height: 18, backgroundColor: '#D9E2F0' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: 10, marginTop: 14, marginBottom: 17 },
  filterTrigger: { width: 36, height: 36, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    alignItems: 'center', justifyContent: 'center' },
  filterTriggerOpen: { borderColor: 'rgba(0, 91, 255, 0.55)', backgroundColor: 'rgba(0, 91, 255, 0.09)' },
  control: { height: 36, borderColor: '#DCE5F2', borderRadius: 8, maxWidth: '100%' },
  // .orders-filter-control: 14 px, weight 560, #1F3156.
  controlText: { fontSize: 14, fontWeight: '500', color: '#1F3156' },
  compactFilter: { flexBasis: 118, flexGrow: 1, minWidth: 118, maxWidth: '100%' },
  searchWrap: { flexGrow: 1, flexBasis: 205, minWidth: 195, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8,
    height: 36, borderWidth: 1, borderColor: '#DCE5F2', borderRadius: 8, backgroundColor: colors.white },
  searchFull: { flexBasis: '100%' },
  search: { flex: 1, height: 34, padding: 0, fontSize: 14, color: '#1F3156' },
  searchClear: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },

  center: { paddingVertical: 48, alignItems: 'center', gap: 4, paddingHorizontal: spacing.lg },
  errTitle: { fontSize: fontSize.base, fontWeight: '500', color: colors.danger },
  errSub: { fontSize: fontSize.sm, color: colors.textMuted },
  empty: { paddingVertical: 48, textAlign: 'center', color: colors.textMuted },
  footerLoad: { paddingVertical: spacing.md, alignItems: 'center' },
  footerDone: { paddingVertical: spacing.md, textAlign: 'center', fontSize: fontSize.xs, color: colors.textLight },

  tableCard: { borderWidth: 1, borderColor: '#E4EBF5', borderRadius: 16, backgroundColor: colors.white, overflow: 'hidden',
    shadowColor: '#1B345D', shadowOpacity: 0.045, shadowRadius: 14, shadowOffset: { width: 0, height: 7 } },
  tableCardWithHeader: { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  stickyTableHeader: { borderWidth: 1, borderBottomWidth: 0, borderColor: '#E4EBF5', borderTopLeftRadius: 16, borderTopRightRadius: 16,
    overflow: 'hidden', backgroundColor: '#F8FAFD' },
  thead: { flexDirection: 'row', alignItems: 'center', height: 46, borderBottomWidth: 1, borderBottomColor: '#E9EEF5', backgroundColor: '#F8FAFD' },
  th: { paddingHorizontal: 12, fontSize: 12, fontWeight: '600', color: '#657691', textAlign: 'center' },
  right: { textAlign: 'right' },
  centerText: { textAlign: 'center' },
  firstCell: { paddingLeft: 19 },
  tr: { flexDirection: 'row', alignItems: 'center', minHeight: 56, borderBottomWidth: 1, borderBottomColor: '#E8EEF6' },
  trLast: { borderBottomWidth: 0 },
  td: { paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, lineHeight: 19, color: '#506383' },
  tdStrong: { fontWeight: '600', color: '#1A294A' },
  tdCell: { paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
  tdActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  offsiteChip: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: colors.primarySoft },
  offsiteText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  rowEdit: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowAction: { width: 29, height: 29, borderRadius: 8, borderWidth: 1, borderColor: '#E4EAF4', backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center' },

  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  exportNote: { fontSize: fontSize.sm, color: colors.textSecondary },
  editorSub: { fontSize: fontSize.sm, color: colors.textMuted },
  textarea: { minHeight: 84, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textPrimary, textAlignVertical: 'top' },
  restoreNote: { backgroundColor: colors.primarySoft, color: colors.primary, borderRadius: radius.sm, paddingHorizontal: 12,
    paddingVertical: 8, fontSize: fontSize.xs },
});
