import { ORDER_TYPES } from '@/screens/waiter/orderRules';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ActivityIndicator, View } from '@/components/themed';
import React, { useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, StyleSheet, useWindowDimensions, type ScrollViewInstance, type ViewStyle } from 'react-native';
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
  useReceiptSourceNames,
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
import { REPORT_PERIODS, ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { useStatsPeriod } from './StatisticsPeriodContext';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { useRoom } from './reportSurface';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { shareWarehouseWorkbook } from './WarehouseWorkbook';

/** Заказ можно отменить, пока он не оплачен/не отменён/не отклонён. */
const CANCELLABLE = new Set<OrderStatus>([
  'draft', 'sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready',
  'picked_up', 'served', 'waiting_payment', 'partially_rejected',
]);

const STATUS_OPTIONS = [
  { value: 'paid', label: 'Оплачен' },
  { value: 'active', label: 'Не оплачен' },
  { value: 'cancelled', label: 'Отменён' },
];
const PAYMENT_OPTIONS = [
  { value: 'cash', label: 'Наличные' },
  { value: 'qr', label: 'QR' },
  { value: 'mixed', label: 'Смешанная' },
  { value: 'card', label: 'Карта' },
];
const COMMENT_OPTIONS = [
  { value: 'with', label: 'С комментарием' },
  { value: 'without', label: 'Без комментария' },
];

/**
 * The chosen values of a filter in the order of its options (PWA OrdersFilters).
 * Unknown values are dropped; choosing every option is the same as choosing none.
 */
function listOf(value: string | undefined, options: readonly { value: string }[]) {
  const picked = new Set((value ?? '').split(','));
  const values = options.map((option) => option.value).filter((option) => picked.has(option));
  return values.length === options.length ? [] : values;
}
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

type FilterOption = { value: string; label: string; translate?: boolean };

// PWA OrdersTable columns: widths and default visibility (the comment and source name columns are opt-in).
const ORDER_COLUMNS = {
  number: { label: '№ заказа', width: 92 },
  sourceName: { label: 'Название источника', width: 180 },
  date: { label: 'Дата и время', width: 156 },
  openedAt: { label: 'Дата открытия', width: 156 },
  table: { label: 'Стол', width: 122 },
  waiter: { label: 'Официант', width: 128 },
  amount: { label: 'Сумма', width: 104 },
  status: { label: 'Статус заказа', width: 198 },
  payment: { label: 'Способ оплаты', width: 164 },
  comment: { label: 'Комментарий', width: 220 },
  actions: { label: 'Действия', width: 124 },
} as const;
type OrderColumn = keyof typeof ORDER_COLUMNS;
const ALL_COLUMNS = Object.keys(ORDER_COLUMNS) as OrderColumn[];
const AVAILABLE_COLUMNS: OrderColumn[] = ALL_COLUMNS.filter((key) => key !== 'openedAt');
const DEFAULT_COLUMNS: OrderColumn[] = AVAILABLE_COLUMNS.filter((key) => key !== 'comment' && key !== 'sourceName');
/** PWA «Чеки»: every column but the actions; by default the opening and the closing time of each receipt. */
const RECEIPT_COLUMNS: OrderColumn[] = ALL_COLUMNS.filter((key) => key !== 'actions');
const DEFAULT_RECEIPT_COLUMNS: OrderColumn[] = ['number', 'waiter', 'openedAt', 'date', 'payment', 'amount', 'status'];
const CHANNEL_LABELS = { pos: 'В заведении', qr: 'QR-меню', pickup: 'Самовывоз', delivery: 'Доставка' } as const;

/** PWA orderColumnLabel: on paid receipts the date is the closing time. */
function columnLabel(key: OrderColumn, byClose: boolean) {
  return key === 'date' && byClose ? 'Дата закрытия' : ORDER_COLUMNS[key].label;
}

/** PWA OrdersTable sourceName: the source the order was taken under, else its channel. */
function sourceNameLabel(order: Order & { orderSourceNameSnapshot?: string | null }, t: TFunc) {
  return order.orderSourceNameSnapshot ?? t(CHANNEL_LABELS[order.source ?? 'pos']);
}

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

/**
 * Заказы (владелец/админ) — порт PWA OrdersPage с тулбаром фильтров, столбцами и экспортом чеков.
 * receipts: «Статистика → Чеки», оплаченные чеки по дате закрытия, только просмотр, с периодом статистики.
 */
export function OrdersScreen({ initialOrderId, initialFilter, scope = 'admin', receipts = false }: {
  initialOrderId?: string;
  initialFilter?: AdminOrdersFilter;
  scope?: 'admin' | 'terminal';
  receipts?: boolean;
} = {}) {
  const t = useT();
  const readOnly = scope === 'terminal' || receipts;
  const { width } = useWindowDimensions();
  const compactFilters = width <= 480;
  const today = React.useMemo(() => warehouseLocalTime().date, []);
  const [chosenStatuses, setStatuses] = useState(() => listOf(initialFilter?.tab, STATUS_OPTIONS));
  const statuses = receipts ? ['paid'] : chosenStatuses;
  const [sourceNames, setSourceNames] = useState<string[]>([]);
  const [paymentMethods, setPaymentMethods] = useState(() => listOf(initialFilter?.paymentMethod, PAYMENT_OPTIONS));
  const [orderTypes, setOrderTypes] = useState<string[]>([]);
  const [comments, setComments] = useState<string[]>([]);
  const [waiterIds, setWaiterIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OrderSort>('default');
  const [period, setPeriod] = useState<ReportPeriodPreset>(initialFilter?.from ? 'custom' : 'all');
  const [custom, setCustom] = useState({ from: initialFilter?.from ?? '', to: initialFilter?.to ?? '' });
  React.useEffect(() => {
    if (!initialFilter) return;
    setStatuses(listOf(initialFilter.tab, STATUS_OPTIONS));
    setPaymentMethods(listOf(initialFilter.paymentMethod, PAYMENT_OPTIONS));
    if (initialFilter.from) {
      setPeriod('custom');
      setCustom({ from: initialFilter.from, to: initialFilter.to ?? initialFilter.from });
    }
  }, [initialFilter]);
  const byClose = statuses.length === 1 && statuses[0] === 'paid';
  const showTenderRevenue = paymentMethods.length > 0 && !paymentMethods.includes('mixed');
  const statsPeriod = useStatsPeriod('week');
  const range = receipts ? statsPeriod.range
    : reportPeriodRange(period, today, custom.from || reportPeriodRange('month', today).dateFrom, custom.to || today);

  const columnOptions = receipts ? RECEIPT_COLUMNS : readOnly ? AVAILABLE_COLUMNS.filter((key) => key !== 'actions') : AVAILABLE_COLUMNS;
  const defaultColumns = receipts ? DEFAULT_RECEIPT_COLUMNS : readOnly ? DEFAULT_COLUMNS.filter((key) => key !== 'actions') : DEFAULT_COLUMNS;
  const [savedColumns, saveColumns] = useColumnPreference<OrderColumn>(receipts ? 'stats-receipts' : scope + '-orders-columns', defaultColumns);
  const visibleColumns = [...new Set([columnOptions[0], ...savedColumns])].filter((key) => columnOptions.includes(key));
  const tableWidth = visibleColumns.reduce((total, key) => total + ORDER_COLUMNS[key].width, 0);
  // The card as laid out: beside the side menu it is narrower than the window. 2 px are its borders.
  const { room, onLayout: onTableLayout } = useRoom();
  const available = room - 2;
  const scale = tableWidth < available ? available / tableWidth : 1;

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
  const waiterOptions: FilterOption[] = (waiters.data ?? []).map((w) => ({ value: w.id, label: w.name, translate: false }));
  const sourceNamesQ = useReceiptSourceNames(scope);
  const sourceOptions: FilterOption[] = (sourceNamesQ.data ?? []).map((name) => ({ value: name, label: name, translate: false }));

  // Several values of one filter go to the API as a comma list; both comment choices mean no comment filter.
  const filters = {
    tab: statuses.join(',') || 'all', search, paymentMethod: paymentMethods.join(','), waiterId: waiterIds.join(','),
    orderType: orderTypes.join(',') || undefined,
    comments: comments.length === 1 ? comments[0] as 'with' | 'without' : undefined,
    sourceName: sourceNames.join(',') || undefined,
    ...range, ...(byClose ? { dateField: 'closed' as const } : {}),
  };
  const listFilters = { ...filters, ...sortRequest(sort) };
  const ordersQ = useAdminOrdersInfinite(listFilters, scope);
  const summaryQ = useOrdersSummary(filters, scope);
  const items = ordersQ.data?.pages.flatMap((p) => p.items) ?? [];
  const ordersError = ordersQ.isError ? apiError(ordersQ.error) : null;
  const s = summaryQ.data;
  const placeholder = summaryQ.isPending ? '…' : '—';
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = ordersQ;

  const periodFilter = receipts ? <ReportPeriodFilter preset={statsPeriod.preset} today={statsPeriod.today} range={range}
    label="Дата закрытия" allCaption="За всё время" presets={REPORT_PERIODS} onPreset={statsPeriod.onPreset} onRange={statsPeriod.onRange} />
    : <ReportPeriodFilter preset={period} today={today} range={range}
      label={byClose ? 'Дата закрытия' : 'Период'} allCaption="За всё время" onPreset={setPeriod}
      onRange={(from, to) => { setCustom({ from, to }); setPeriod('custom'); }} />;
  // The period, the waiters and the sort order sit in the toolbar. Status, type, payment and comments are chosen
  // in the «Фильтры» panel, several values per group: a tap applies at once, «Все …» clears the group (PWA OrdersFilters).
  const allFilterGroups: { key: string; label: string; allLabel: string; values: string[]; options: readonly FilterOption[]; onChange: (values: string[]) => void }[] = [
    { key: 'status', label: 'Статус заказа', allLabel: 'Все статусы', values: statuses, options: STATUS_OPTIONS, onChange: setStatuses },
    { key: 'type', label: 'Тип заказа', allLabel: 'Все типы заказов', values: orderTypes, options: ORDER_TYPES, onChange: setOrderTypes },
    { key: 'payment', label: 'Способ оплаты', allLabel: 'Все способы оплаты', values: paymentMethods, options: PAYMENT_OPTIONS, onChange: setPaymentMethods },
    { key: 'source', label: 'Название источника', allLabel: 'Все источники', values: sourceNames, options: sourceOptions, onChange: setSourceNames },
    { key: 'comments', label: 'Комментарии к чекам', allLabel: 'Все чеки', values: comments, options: COMMENT_OPTIONS, onChange: setComments },
  ];
  // Receipts are paid by definition: no status group.
  const filterGroups = receipts ? allFilterGroups.filter(({ key }) => key !== 'status') : allFilterGroups;
  const activeFilters = filterGroups.filter(({ values }) => values.length > 0).length;
  function clearFilters() {
    if (!receipts) setStatuses([]);
    setOrderTypes([]); setPaymentMethods([]); setSourceNames([]); setComments([]);
  }
  const toolbarControl = (preferredWidth: number): ViewStyle => ({
    ...styles.control, width: compactFilters ? '100%' : width <= 800 ? Math.min(preferredWidth, 190) : preferredWidth,
  });
  // On a phone the controls share rows; «Все официанты» needs a wider start than the period to stay whole.
  const toolbarItem = (key: string, control: React.ReactNode, compactBasis = 118) => compactFilters
    ? <View key={key} style={[styles.compactFilter, { flexBasis: compactBasis }]}>{control}</View>
    : <React.Fragment key={key}>{control}</React.Fragment>;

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

  const headerScroll = React.useRef<ScrollViewInstance>(null);
  const rowsScroll = React.useRef<ScrollViewInstance>(null);
  const horizontalDriver = React.useRef<'header' | 'rows'>('rows');
  const syncColumns = (source: 'header' | 'rows', event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (horizontalDriver.current !== source) return;
    const target = source === 'header' ? rowsScroll : headerScroll;
    target.current?.scrollTo({ x: event.nativeEvent.contentOffset.x, animated: false });
  };
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const showColumns = !cards && !ordersQ.isLoading && !ordersError && items.length > 0;
  const gridWidth = tableWidth * scale;

  return (
    <>
      {receipts ? <WorkspaceHeaderCount count={s?.total} /> : null}
      <WorkspaceHeaderActions>
        <ReorderableColumnMenu columns={visibleColumns} available={columnOptions} defaults={defaultColumns}
          label={(key) => columnLabel(key, receipts)} onChange={saveColumns} />
        {scope === 'admin' && canAction('exportReports') ? <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт"
          disabled={!items.length || !!ordersError} onPress={() => setExportOpen(true)} /> : null}
        {receipts ? periodFilter : null}
      </WorkspaceHeaderActions>
      <SheetScrollView style={styles.page} contentContainerStyle={[styles.pageContent, width >= 1024 && { padding: spacing.xl }, scope === 'admin' && styles.pageContentAdmin]}
        stickyHeaderIndices={showColumns ? [2] : undefined}
        showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled">
        <View style={[styles.summary, scope === 'admin' && styles.summaryPlain, width <= 800 && styles.summaryNarrow]} accessibilityState={{ busy: summaryQ.isPending }}>
          <Sum label={receipts ? 'Чеков' : 'Всего заказов'} value={s ? String(s.total) : placeholder} />
          {!receipts ? <>
            <Sep narrow={width <= 800} />
            <Sum label="Оплачено" value={s ? String(s.paid) : placeholder} />
            <Sep narrow={width <= 800} />
            <Sum label="Не оплачено" value={s ? String(s.unpaid) : placeholder} />
            <Sep narrow={width <= 800} />
            <Sum label="Отменено" value={s ? String(s.cancelled) : placeholder} />
          </> : null}
          <Sep narrow={width <= 800} />
          <Sum label={showTenderRevenue ? 'Выручка по чекам' : 'Выручка'} value={s ? money(s.revenue) : placeholder} />
          {showTenderRevenue ? <>
            <Sep narrow={width <= 800} />
            <Sum label={paymentMethods.length > 1 ? 'По выбранным способам оплаты' : 'По выбранному способу оплаты'} value={s?.tenderRevenue != null ? money(s.tenderRevenue) : placeholder} />
          </> : null}
        </View>

        <AnchoredSelectScope>
        <View style={styles.filters}>
          <ColumnMenu title="Фильтры" align="start" onReset={activeFilters ? clearFilters : undefined}
            trigger={(open, expanded) => <FastPressable onPress={open} accessibilityRole="button"
              accessibilityLabel={activeFilters ? `${t('Фильтры')}: ${activeFilters}` : t('Фильтры')}
              accessibilityState={{ expanded }} style={[styles.filterTrigger, expanded && styles.filterTriggerOpen]}>
              <AdminIcon name="sliders" size={20} color={colors.textPrimary} />
              {activeFilters ? <View style={styles.filterCount}><Text style={styles.filterCountText}>{activeFilters}</Text></View> : null}
            </FastPressable>}>
            {filterGroups.map((group, index) => <ChoiceGroup key={group.key} label={group.label} allLabel={group.allLabel}
              values={group.values} options={group.options} onChange={group.onChange} style={index > 0 ? styles.filterGroupNext : undefined} />)}
          </ColumnMenu>
          {receipts ? null : toolbarItem('period', periodFilter)}
          {toolbarItem('waiter', <WaiterFilter values={waiterIds} options={waiterOptions} onChange={setWaiterIds} style={toolbarControl(188)} />, 160)}
          {toolbarItem('sort', <Select textStyle={styles.controlText} style={toolbarControl(256)} title="Сортировка" value={sort} onChange={setSort} options={SORT_OPTIONS} />)}
          <View style={[styles.searchWrap, compactFilters && styles.searchFull]}>
            <PwaIcon name="search" size={18} color="#64799E" />
            <TextInput style={styles.search} placeholder={t('Номер чека, блюдо или сотрудник')} placeholderTextColor="#93A3BE"
              accessibilityLabel={t(receipts ? 'Поиск по чекам' : 'Поиск по заказам')} value={search} onChangeText={setSearch} />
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
                {columnLabel(key, byClose)}
              </Text>)}
            </View>
          </SheetScrollView>
        </View> : null}

        <View style={[styles.tableCard, showColumns && styles.tableCardWithHeader]} onLayout={onTableLayout}>
          {ordersQ.isLoading ? (
            <AdminLoadingSkeleton />
          ) : ordersError ? (
            <View style={styles.center}>
              <Text style={styles.errTitle} translate>{receipts ? 'Не удалось загрузить чеки' : 'Не удалось загрузить заказы'}</Text>
              <Text style={styles.errSub}>{ordersError}</Text>
            </View>
          ) : items.length === 0 ? (
            <Text style={styles.empty} translate>{receipts ? 'Чеки не найдены' : 'Заказы не найдены'}</Text>
          ) : cards ? (
            <View accessibilityLabel={t(receipts ? 'Чеки' : 'Заказы')}>
              {items.map((order, index) => <OrderCard key={order.id} order={order} columns={visibleColumns} byClose={byClose} receipts={receipts}
                first={index === 0}
                onOpen={() => { setDetailsOrder(order); setDetailId(order.id); }}
                onEdit={canEditOrders && order.status !== 'paid' ? () => openStatusEditor(order) : undefined}
                onCancel={canCancelOrders && CANCELLABLE.has(order.status) ? () => setCancelTarget(order) : undefined} />)}
            </View>
          ) : (
            <SheetScrollView ref={rowsScroll} horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16} onScrollBeginDrag={() => { horizontalDriver.current = 'rows'; }}
              onScroll={(event) => syncColumns('rows', event)}>
              <View style={{ width: gridWidth }} accessibilityLabel={t(receipts ? 'Чеки' : 'Заказы')}>
                {items.map((order, index) => <OrderRow key={order.id} order={order} columns={visibleColumns} scale={scale} byClose={byClose} receipts={receipts}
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
            <Text style={styles.footerDone} translate>{receipts ? 'Все чеки загружены' : 'Все заказы загружены'}</Text>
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

function OrderRow({ order, columns, scale, byClose, receipts, last, onOpen, onEdit, onCancel }: {
  order: Order;
  columns: OrderColumn[];
  scale: number;
  byClose: boolean;
  receipts: boolean;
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
        if (key === 'openedAt') return text(key, receipts && order.createdAt ? businessDateTime(order.createdAt) : '—');
        if (key === 'sourceName') return text(key, sourceNameLabel(order, t));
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
          <OrderActions order={order} onOpen={onOpen} onEdit={onEdit} onCancel={onCancel} />
        </View>;
      })}
    </FastPressable>
  );
}

/** PWA OrdersTable actions: «Просмотр», «Изменить статус» and «⋯» with «Отменить». */
function OrderActions({ order, onOpen, onEdit, onCancel }: { order: Order; onOpen: () => void; onEdit?: () => void; onCancel?: () => void }) {
  const t = useT();
  const number = displayOrderNumber(order.orderNumber);
  return <RowActions>
    <RowActionButton kind="view" label={`${t('Просмотр')}: ${number}`} onPress={onOpen} />
    {onEdit ? <RowActionButton kind="edit" label={t('Изменить статус')} onPress={onEdit} /> : null}
    <RowActionsMenu label={`${t('Другие действия')}: ${number}`}
      actions={onCancel ? [{ label: 'Отменить', danger: true, onAction: onCancel }] : []} />
  </RowActions>;
}

/** The order as a block on a phone: the number and the amount on top, the chosen columns under them. */
function OrderCard({ order, columns, byClose, receipts, first, onOpen, onEdit, onCancel }: {
  order: Order;
  columns: OrderColumn[];
  byClose: boolean;
  receipts: boolean;
  first: boolean;
  onOpen: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const date = byClose ? order.closedAt : order.createdAt;
  const number = displayOrderNumber(order.orderNumber);
  const actions = columns.includes('actions') ? <OrderActions order={order} onOpen={onOpen} onEdit={onEdit} onCancel={onCancel} /> : null;
  return <RecordCard first={first} onPress={onOpen} accessibilityLabel={`${t('Заказ')} ${number}`}
    title={columns.includes('amount') ? `${number} · ${money(order.finalAmount)}` : number} trailing={actions}>
    {columns.map((key) => {
      const label = columnLabel(key, byClose);
      if (key === 'number' || key === 'amount' || key === 'actions') return null;
      if (key === 'date') return <RecordMetric key={key} label={label} value={date ? businessDateTime(date) : '—'} />;
      if (key === 'openedAt') return <RecordMetric key={key} label={label} value={receipts && order.createdAt ? businessDateTime(order.createdAt) : '—'} />;
      if (key === 'sourceName') return <RecordMetric key={key} label={label} value={sourceNameLabel(order, t)} />;
      if (key === 'table') return <RecordMetric key={key} label={label} value={orderPlaceLabel(order, t)} />;
      if (key === 'waiter') return <RecordMetric key={key} label={label} value={order.waiter?.name ?? (order.source === 'delivery' ? t('Онлайн-заказ') : 'QR menu')} />;
      if (key === 'payment') return <RecordMetric key={key} label={label} value={paymentCell(order, t)} />;
      if (key === 'comment') return <RecordMetric key={key} label={label} value={order.comment || '—'} wide />;
      return <RecordMetric key={key} label={label}><OrderStatusBadges order={order} size="table" align="start" /></RecordMetric>;
    })}
  </RecordCard>;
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

/** «Все …» first, then the values; any number of them may be ticked. */
function ChoiceGroup({ label, allLabel, values, options, onChange, style, showTitle = true }: {
  label: string;
  allLabel: string;
  values: string[];
  options: readonly FilterOption[];
  onChange: (values: string[]) => void;
  style?: ViewStyle;
  showTitle?: boolean;
}) {
  const t = useT();
  const toggle = (value: string) => {
    const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
    const ordered = options.map((option) => option.value).filter((option) => next.includes(option));
    onChange(ordered.length === options.length ? [] : ordered);
  };
  return <View role="group" accessibilityLabel={t(label)} style={style}>
    {showTitle ? <Text style={styles.filterGroupTitle} translate>{label}</Text> : null}
    <ChoiceOption label={allLabel} checked={values.length === 0} onPress={() => { if (values.length) onChange([]); }} />
    {options.map((option) => <ChoiceOption key={option.value} label={option.label} translate={option.translate !== false}
      checked={values.includes(option.value)} onPress={() => toggle(option.value)} />)}
  </View>;
}

function ChoiceOption({ label, checked, translate = true, onPress }: { label: string; checked: boolean; translate?: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked }} style={styles.filterOption} onPress={onPress}>
    <Text style={[styles.filterOptionText, checked && styles.filterOptionSelected]} numberOfLines={1} translate={translate}>{label}</Text>
    {checked ? <PwaIcon name="check" size={16} color={colors.primary} /> : null}
  </FastPressable>;
}

/** Waiters in the toolbar: several may be chosen at once (PWA WaiterFilter). */
function WaiterFilter({ values, options, onChange, style }: {
  values: string[]; options: FilterOption[]; onChange: (values: string[]) => void; style: ViewStyle;
}) {
  const t = useT();
  const chosen = options.filter((option) => values.includes(option.value));
  const label = chosen.length === 0 ? t('Все официанты') : chosen.length === 1 ? chosen[0].label : `${t('Официанты')}: ${chosen.length}`;
  return <ColumnMenu title="Официанты" align="start" onReset={values.length ? () => onChange([]) : undefined}
    trigger={(open, expanded) => <FastPressable onPress={open} accessibilityRole="button" accessibilityLabel={`${t('Официант')}: ${label}`}
      accessibilityState={{ expanded }} style={[styles.menuTrigger, style, expanded && styles.menuTriggerOpen]}>
      <Text style={styles.menuTriggerText} numberOfLines={1}>{label}</Text>
      <View style={expanded && styles.flipped}><PwaIcon name="chevronDown" size={14} color={colors.textMuted} /></View>
    </FastPressable>}>
    <ChoiceGroup label="Официанты" allLabel="Все официанты" values={chosen.map((option) => option.value)} options={options}
      onChange={onChange} showTitle={false} />
  </ColumnMenu>;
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
  pageContentAdmin: { paddingTop: 8 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 15, rowGap: 7, minHeight: 56, paddingVertical: 12,
    paddingHorizontal: 19, borderWidth: 1, borderColor: '#E8EEF7', borderRadius: 15, backgroundColor: colors.white,
    shadowColor: '#1A3768', shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  // main.orders-workspace .orders-summary: a plain line of figures right under the workspace header.
  summaryPlain: { minHeight: 0, paddingVertical: 4, paddingHorizontal: 0, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent',
    shadowOpacity: 0 },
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
  // The waiter trigger looks like the Select beside it.
  menuTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderWidth: 1,
    backgroundColor: colors.white, paddingHorizontal: spacing.md },
  menuTriggerOpen: { borderColor: 'rgba(0, 91, 255, 0.55)' },
  menuTriggerText: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: '#1F3156' },
  flipped: { transform: [{ rotate: '180deg' }] },
  compactFilter: { flexBasis: 118, flexGrow: 1, minWidth: 118, maxWidth: '100%' },
  searchWrap: { flexGrow: 1, flexBasis: 205, minWidth: 195, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8,
    height: 36, borderWidth: 1, borderColor: '#DCE5F2', borderRadius: 8, backgroundColor: colors.white },
  searchFull: { flexBasis: '100%' },
  search: { flex: 1, height: 34, padding: 0, fontSize: 14, color: '#1F3156' },
  searchClear: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  filterCount: { position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  filterCountText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  filterGroupNext: { marginTop: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.border },
  filterGroupTitle: { paddingTop: 8, paddingBottom: 4, paddingHorizontal: 1, fontSize: 12, fontWeight: '600', color: colors.textMuted },
  filterOption: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingHorizontal: 8, borderRadius: 6 },
  filterOptionText: { flexShrink: 1, fontSize: 14, color: colors.textPrimary },
  filterOptionSelected: { color: colors.primary, fontWeight: '600' },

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

  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  exportNote: { fontSize: fontSize.sm, color: colors.textSecondary },
  editorSub: { fontSize: fontSize.sm, color: colors.textMuted },
  textarea: { minHeight: 84, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textPrimary, textAlignVertical: 'top' },
  restoreNote: { backgroundColor: colors.primarySoft, color: colors.primary, borderRadius: radius.sm, paddingHorizontal: 12,
    paddingVertical: 8, fontSize: fontSize.xs },
});
