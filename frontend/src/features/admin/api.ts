import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { applyOrderStatusToCache } from '@/lib/order-cache';
import type { EmployeePermissions, FloorPlanTable, Order, OrderStatus, PaymentMethod, PrepStation, ReceiptPrintRequest, Role, TableStatus } from '@/types';

// ---------- Типы ответов ----------
export interface AdminTableItem {
  id: string;
  number: number;
  name?: string | null;
  seats: number;
  status: TableStatus;
  isActive: boolean;
  hallId: string;
  qrToken?: string;
}
export interface AdminHall {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  tables: AdminTableItem[];
  floorPlan?: FloorPlanTable[] | null;
  floorPlanVersion?: number;
  useFloorPlan?: boolean | null;
}
export interface AdminCategory {
  sourceRules?: { sourceId: string; visible: boolean }[];
  taxId?: string | null;
  parentId?: string | null;
  taxMode?: 'inherit' | 'none' | 'explicit';
  imageUrl?: string | null;
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  prepStation: PrepStation;
  coverColor?: string | null;
  _count: { dishes: number };
}
export type MenuCategoryInput = { sourceRules?: AdminCategory['sourceRules']; name: string; prepStation?: PrepStation; parentId?: string | null;
  taxMode?: AdminCategory['taxMode']; taxId?: string | null; imageUrl?: string };
export interface AdminDish {
  taxId?: string | null;
  taxExempt?: boolean;
  catalogKind?: 'goods' | 'recipe';
  stockIngredientId?: string | null;
  hasDirectStock?: boolean;
  hasRecipe?: boolean;
  id: string;
  name: string;
  description: string | null;
  price: string;
  categoryId: string;
  category: { id: string; name: string; taxId?: string | null };
  discountType: 'none' | 'percent' | 'fixed';
  discountValue: string;
  isAvailable: boolean;
  isActive: boolean;
  cookingTime: number | null;
  cookingTimeSeconds?: number;
  trackInventory?: boolean;
  stock?: number;
  initialStock?: number;
  unit?: string;
  prepStation: PrepStation | null;
  voiceName?: string | null;
  isSet?: boolean;
  isWeighted?: boolean;
  weightedMeasure?: 'weight' | 'volume';
  weightedPriceBase?: number;
  // «Не участвует в скидках»: акции при оплате не снижают цену.
  excludeFromDiscounts?: boolean;
  setComponents?: AdminSetComponent[];
  variants: AdminDishVariant[];
  // Лёгкая ссылка на фото блюда (/dishes/:id/image?v=…) или null.
  imageUrl?: string | null;
}
export interface AdminGood extends AdminDish {
  goodsCosts?: { variantName: string | null; foodCost: number | null; foodCostExcludingVat?: number | null;
    costKnown: boolean; markupPercent: number | null }[];
  goodsStation: PrepStation;
  goodsPrice: number;
  goodsUnits: string[];
}
export interface AdminSetComponent {
  id: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
  dishVariantId?: string | null;
  dish: { id: string; name: string; price: string };
  dishVariant?: { id: string; name: string; price: string } | null;
}
export interface AdminDishVariant {
  id: string;
  name: string;
  price: string;
  sortOrder: number;
  stock?: number;
  initialStock?: number;
  unit?: string;
}
export interface StaffMember {
  prepStation?: string | null;
  positionId?: string | null;
  positionName?: string | null;
  positionIsStarter?: boolean;
  canManage?: boolean;
  id: string;
  name: string;
  phone: string;
  login?: string | null;
  lastLoginAt?: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
  onShift: boolean;
  /** Whether the employee has a PIN for a locked register; the PIN itself never leaves the server. */
  hasPin?: boolean;
  /** Итоговые права доступа сотрудника. */
  permissions: EmployeePermissions;
}
export interface WaiterReportItem {
  id: string;
  name: string;
  revenue: number;
  closedOrders: number;
  cancelledOrders: number;
}
export interface WaiterOrdersReportItem {
  id: string;
  orderId: string;
  orderedAt: string;
  paidAt: string;
  waiterId: string;
  waiterName: string;
  orderNumber: string;
  tableNumber: number;
  dishName: string;
  categoryName: string;
  station: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}
/** A number of checks with their money, as the detailed staff report counts it by day, hour and kind of order. */
export interface StaffReportTally { checks: number; amount: number; dishes: number; averageCheck: number }
/** An employee in the detailed staff report. Orders of the QR menu that no waiter took are the row with id «qr». */
export interface StaffReportWaiter {
  id: string;
  name: string;
  checks: number;
  amount: number;
  share: number;
  averageCheck: number;
  dishes: number;
  discount: number;
  service: number;
  refunded: number;
  cash: number;
  card: number;
  qr: number;
  other: number;
  averagePaymentSeconds: number;
  openOrders: number;
  openAmount: number;
  /** What the employee earned from the orders by the percent rates of the payroll. */
  salary: number;
}
export type StaffReportOrderKind = 'dine_in' | 'delivery' | 'pickup';
/** A paid check of the period. All sums are net of refunds. */
export interface StaffReportCheck {
  id: string;
  orderNumber: string;
  waiterId: string;
  waiterName: string;
  tableNumber: number;
  kind: StaffReportOrderKind;
  openedAt: string;
  paidAt: string;
  seconds: number;
  dishes: number;
  discount: number;
  service: number;
  deliveryFee: number;
  refunded: number;
  amount: number;
  method: 'cash' | 'card' | 'qr' | 'mixed' | null;
}
export interface WaiterOrdersReportResponse {
  waiter: { id: string; name: string };
  range: { from: string; to: string };
  items: WaiterOrdersReportItem[];
  summary: {
    ordersCount: number;
    dishesCount: number;
    amount: number;
    averagePaymentSeconds: number;
  };
  /** The money of the period as the cashier's report of the register shows it. */
  totals: {
    revenue: number; checks: number; averageCheck: number; dishes: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number; salary: number; averagePaymentSeconds: number;
  };
  waiters: StaffReportWaiter[];
  orders: StaffReportCheck[];
  kinds: ({ kind: StaffReportOrderKind } & StaffReportTally)[];
  stations: { station: string; amount: number }[];
  /** By business day (YYYY-MM-DD) and by hour of the day in the cafe's time. */
  days: ({ day: string } & StaffReportTally)[];
  hours: ({ hour: number } & StaffReportTally)[];
  open: { orders: number; amount: number; waiters: { id: string; name: string; orders: number; amount: number }[] };
}
export interface OrdersPage {
  items: Order[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}
export interface StatsDashboard {
  cards: {
    revenueToday: number;
    ordersToday: number;
    avgCheck: number;
    revenuePeriod: number;
    ordersPeriod: number;
  };
  trends: { revenue: number; orders: number; avgCheck: number };
  revenueSeries: { label: string; amount: number }[];
  peakHours: { hour: string; amount: number; orders: number }[];
  paymentMethods: { method: PaymentMethod; amount: number; percent: number }[];
  topDishes: { name: string; amount: number; count: number }[];
  topWaiters: { name: string; amount: number; orders: number; avgCheck: number }[];
  prepared: {
    total: number;
    avgPerDay: number;
    uniqueDishes: number;
    maxPerDay: number;
    dishes: { name: string; count: number }[];
  };
  drinks: {
    total: number;
    dishes: { name: string; count: number }[];
  };
  period: StatsPeriod;
  range: { from: string | null; to: string | null };
}

export interface AuditLogEntry {
  id: string;
  createdAt: string;
  userId: string | null;
  userName: string | null;
  userRole: Role | null;
  actionType: string;
  entityType: string;
  entityId: string | null;
  tableId: string | null;
  orderId: string | null;
  description: string | null;
  oldValue: unknown;
  newValue: unknown;
  metadata: Record<string, unknown> | null;
}
export interface AuditLogPage {
  items: AuditLogEntry[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}
export interface AuditFilterOptions {
  users: { id: string; name: string }[];
  actionTypes: string[];
}


// ---------- Хелперы ----------
const get = async <T,>(url: string) => (await api.get<T>(url)).data;

function useInvalidate(keys: string[][]) {
  const qc = useQueryClient();
  return () => keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
}

// ========== СТАТИСТИКА ==========
export type StatsPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';

type StatsPeriodParams = { period: StatsPeriod; from?: string; to?: string };

function statisticsQuery(params: StatsPeriodParams) {
  const q = new URLSearchParams();
  q.set('period', params.period);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  return q;
}

export function useStatistics(params: StatsPeriodParams, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'stats', params],
    queryFn: () => get<StatsDashboard>(`/admin/statistics?${statisticsQuery(params)}`),
    enabled,
  });
}

export type ProductStats = {
  id: string; name: string; categoryId: string; category: string; waiterId: string; waiter: string;
  quantity: number; gross: number; discount: number; revenue: number; cost: number | null; profit: number | null;
  partialCost: number | null; partialProfit: number | null;
  productKey: string; variantKey: string; baseName: string; costBasis: number | null; profitBasis: number | null;
};

export interface StatisticsReports {
  range: { from: string | null; to: string };
  sales: { date: string; paidAmount: number; refundedAmount: number; revenue: number; orders: number; avgCheck: number; discount: number;
    cost: number | null; partialCost: number | null; profit: number | null; partialProfit: number | null }[];
  products: ProductStats[];
  categories: { id: string; name: string; quantity: number; revenue: number; cost: number | null; tax: number | null; profit: number | null; partialProfit?: number | null }[];
  staff: { id: string; name: string; revenue: number; orders: number; avgCheck: number; avgSeconds: number | null; profit: number | null; partialProfit?: number | null }[];
  modifiers: { id: string; name: string; set: string | null; quantity: number; revenue: number;
    cost: number | null; partialCost: number | null; profit: number | null; partialProfit: number | null }[];
  payments: { date: string; orders: number; cash: number; card: number; qr: number; other: number; total: number }[];
}

export type OverviewFigure = { value: number; partial: boolean } | null;
export type OverviewTotals = {
  revenue: { receipts: number; products: number; delivery: number; service: number; otherIncome: number | null; income: number | null };
  checks: number; avgCheck: number; itemsSold: number; discounts: number; refunds: { amount: number; checks: number };
  salesCost: OverviewFigure; salesTax: number; salesProfit: OverviewFigure; expenses: OverviewFigure; netProfit: OverviewFigure;
};
export interface StatisticsOverview {
  range: { from: string; to: string; days: number; allTime: boolean };
  previousRange: { from: string; to: string; days: number; cutAt: string | null } | null;
  access: { costs: boolean; profitLoss: boolean };
  totals: OverviewTotals;
  previous: OverviewTotals | null;
  series: {
    days: { date?: string; week?: string; revenue: number; checks: number; avgCheck: number; salesCost: number | null; salesProfit: number | null }[];
    weekdays: { weekday: number; days: number; revenue: number; checks: number }[];
    hours: { hour: number; revenue: number; checks: number }[];
  };
  payments: { method: 'cash' | 'card' | 'qr' | 'other'; amount: number; checks: number }[];
  categories: { name: string; quantity: number; revenue: number; cost: number | null }[];
  topProducts: { key: string; name: string; category: string; quantity: number; revenue: number; cost: OverviewFigure; profit: OverviewFigure }[];
  unsold: { count: number };
}

/** Owner overview over inclusive days; without `from` it covers all time. */
export function useStatisticsOverview(range: { from?: string; to?: string }) {
  const query = new URLSearchParams();
  if (range.from) query.set('from', range.from);
  if (range.to) query.set('to', range.to);
  return useQuery({
    queryKey: ['admin', 'stats', 'overview', query.toString()],
    queryFn: () => get<StatisticsOverview>(`/admin/statistics/overview?${query}`),
  });
}

export interface StatisticsExpenses {
  range: { from: string; to: string; days: number; allTime: boolean };
  previousRange: { from: string; to: string; days: number; cutAt: string | null } | null;
  total: number; previousTotal: number | null; revenue: number;
  /** Spent from tills whose shift is still open: joins the expenses when the shift is closed. */
  pending: number;
  unpaidSalary: number;
  supplies: { count: number; received: number; debt: number; untracked: number } | null;
  hasCategories: boolean;
  groups: {
    name: string; amount: number; previous: number | null; count: number;
    parts: { name: string | null; amount: number }[];
    operations: { id: string; occurredAt: string; amount: number; note: string | null; account: string; party: string | null; purchaseNumber: number | null }[];
  }[];
  series: { date?: string; week?: string; amount: number; revenue: number }[];
}

/** Where the money went; the key sits under finance so that a new transaction refreshes it. */
export function useStatisticsExpenses(range: { from?: string; to?: string }, enabled = true) {
  const query = new URLSearchParams();
  if (range.from) query.set('from', range.from);
  if (range.to) query.set('to', range.to);
  return useQuery({
    queryKey: ['admin', 'finance', 'expenses', query.toString()],
    queryFn: () => get<StatisticsExpenses>(`/admin/statistics/expenses?${query}`),
    enabled,
  });
}

export function useStatisticsReports(params: StatsPeriodParams, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'stats', 'reports', params],
    queryFn: () => get<StatisticsReports>(`/admin/statistics/reports?${statisticsQuery(params)}`),
    enabled,
  });
}

// ========== ЗАКАЗЫ ==========
export function useOrdersOverview() {
  return useQuery({
    queryKey: ['admin', 'orders', 'overview'],
    queryFn: () =>
      get<{ ordersToday: number; activeCount: number; paidCount: number; cancelledCount: number }>(
        '/admin/orders/overview',
      ),
  });
}
/** `tab`, `orderType`, `paymentMethod` and `waiterId` may hold several values, comma-separated. */
export interface OrdersFilter {
  tab: string;
  search: string;
  page: number;
  sort?: 'default' | 'date' | 'amount';
  sortDirection?: 'asc' | 'desc';
  orderType?: string;
  sourceName?: string;
  dateFrom?: string;
  dateTo?: string;
  dateField?: 'closed';
  paymentMethod?: string;
  comments?: 'with' | 'without';
  waiterId?: string;
}

export type OrderListFilters = Omit<OrdersFilter, 'page'>;

const orderRegisters = {
  admin: { path: '/admin/orders', key: ['admin', 'orders'] },
  terminal: { path: '/terminal/orders', key: ['orders', 'register'] },
} as const;
type OrderRegisterScope = keyof typeof orderRegisters;

function ordersQueryString(params: Partial<OrdersFilter>) {
  const q = new URLSearchParams();
  if (params.tab && params.tab !== 'all') q.set('tab', params.tab);
  if (params.search) q.set('search', params.search);
  if (params.sort && params.sort !== 'default') q.set('sort', params.sort);
  if (params.sortDirection) q.set('sortDirection', params.sortDirection);
  if (params.orderType) q.set('orderType', params.orderType);
  if (params.sourceName) q.set('sourceName', params.sourceName);
  if (params.dateFrom) q.set('dateFrom', params.dateFrom);
  if (params.dateTo) q.set('dateTo', params.dateTo);
  if (params.dateField) q.set('dateField', params.dateField);
  if (params.paymentMethod) q.set('paymentMethod', params.paymentMethod);
  if (params.comments) q.set('comments', params.comments);
  if (params.waiterId) q.set('waiterId', params.waiterId);
  return q;
}

export async function downloadOrdersWorkbook(filters: OrderListFilters, includeDetails: boolean) {
  const params = ordersQueryString(filters);
  if (includeDetails) params.set('includeDetails', 'true');
  const { data } = await api.get<Blob>(`/admin/orders/export.xlsx?${params}`, { responseType: 'blob' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Чеки.xlsx';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useOrderWaiters(scope: OrderRegisterScope = 'admin') {
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'waiters'],
    queryFn: () => get<{ id: string; name: string }[]>(register.path + '/waiters'),
  });
}

export function useReceiptSourceNames(scope: OrderRegisterScope) {
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'source-names'],
    queryFn: () => get<string[]>(register.path + '/source-names'),
  });
}

export function useAdminOrders(params: OrdersFilter) {
  const q = ordersQueryString(params);
  q.set('page', String(params.page));
  q.set('pageSize', '10');
  return useQuery({
    queryKey: ['admin', 'orders', 'list', params],
    queryFn: () => get<OrdersPage>(`/admin/orders?${q.toString()}`),
  });
}

/** Бесконечная подгрузка заказов (длинный список вместо страниц). */
export function useAdminOrdersInfinite(filters: OrderListFilters, scope: OrderRegisterScope = 'admin') {
  const PAGE_SIZE = 30;
  const register = orderRegisters[scope];
  return useInfiniteQuery({
    queryKey: [...register.key, 'infinite', filters],
    refetchInterval: scope === 'terminal' ? 10_000 : false,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const q = ordersQueryString(filters);
      q.set('page', String(pageParam));
      q.set('pageSize', String(PAGE_SIZE));
      return get<OrdersPage>(register.path + '?' + q.toString());
    },
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
  });
}

export function useAdminOrderDetails(id: string | null, scope: OrderRegisterScope = 'admin') {
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'detail', id],
    queryFn: () => get<Order>((scope === 'terminal' ? register.path : '/orders') + '/' + id),
    enabled: !!id,
  });
}

/** Результат пробития фискального чека (ответ /fiscal/...). */
export interface FiscalResult {
  success: boolean;
  simulated?: boolean;
  fiscalReceiptNumber?: string;
  fiscalSign?: string;
  qrCode?: string;
  error?: string;
}

/** Повторить (или впервые пробить) фискальный чек ККМ по заказу — кнопка «Повторить». */
export function useRetryFiscal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      api.post<FiscalResult>(`/fiscal/orders/${orderId}/retry`).then((r) => r.data),
    onSuccess: (_data, orderId) => {
      qc.invalidateQueries({ queryKey: ['admin', 'orders', 'detail', orderId] });
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}

/** Фискализация при печати чека (идемпотентно). Возвращает данные для печати фискального чека. */
export function useFiscalizeForPrint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, requestId }: { orderId: string; requestId?: string }) =>
      api.post<FiscalResult | null>(`/fiscal/orders/${orderId}/print`, undefined, { params: { requestId } }).then((r) => r.data),
    onSuccess: (_data, { orderId }) => {
      qc.invalidateQueries({ queryKey: ['admin', 'orders', 'detail', orderId] });
    },
  });
}

export interface OrdersSummary {
  total: number;
  paid: number;
  unpaid: number;
  cancelled: number;
  revenue: number;
  tenderRevenue?: number | null;
}

/** Сводка по фильтрам журнала без сортировки и пагинации. */
export function useOrdersSummary(params: Omit<OrderListFilters, 'sort' | 'sortDirection'>, scope: OrderRegisterScope = 'admin') {
  const q = ordersQueryString(params);
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'summary', params],
    refetchInterval: scope === 'terminal' ? 10_000 : false,
    queryFn: () => get<OrdersSummary>(register.path + '/summary?' + q.toString()),
  });
}

/** Отмена заказа (с причиной) — официант/админ/владелец. */
export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason?: string }) =>
      api.post<Order>(`/orders/${orderId}/cancel`, { reason }).then((r) => r.data),
    onSuccess: (order) => {
      applyOrderStatusToCache(qc, order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

/** Отмена отдельного блюда администратором/владельцем с обязательной причиной. */
export function useCancelOrderItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, itemId, reason }: { orderId: string; itemId: string; reason: string }) =>
      api.post<Order>(`/orders/${orderId}/items/${itemId}/cancel`, { reason }).then((r) => r.data),
    onSuccess: (order) => {
      applyOrderStatusToCache(qc, order);
      qc.setQueryData(['admin', 'orders', 'detail', order.id], order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
      qc.invalidateQueries({ queryKey: ['admin', 'orders', 'summary'] });
    },
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, status, reason }: { orderId: string; status: OrderStatus; reason?: string }) =>
      api.patch<Order>(`/admin/orders/${orderId}/status`, { status, reason }).then((r) => r.data),
    onSuccess: (order) => {
      applyOrderStatusToCache(qc, order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
      qc.invalidateQueries({ queryKey: ['admin', 'receipt-prints'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

// ========== ЖУРНАЛ ДЕЙСТВИЙ (АУДИТ) ==========
export interface AuditQueryParams {
  from?: string;
  to?: string;
  userId?: string;
  actionType?: string;
  page: number;
}
export function useAuditLogs(params: AuditQueryParams) {
  const q = new URLSearchParams();
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.userId) q.set('userId', params.userId);
  if (params.actionType) q.set('actionType', params.actionType);
  q.set('page', String(params.page));
  q.set('limit', '50');
  return useQuery({
    queryKey: ['audit', 'list', params],
    queryFn: () => get<AuditLogPage>(`/audit-logs?${q.toString()}`),
  });
}
export function useAuditFilters() {
  return useQuery({
    queryKey: ['audit', 'filters'],
    queryFn: () => get<AuditFilterOptions>('/audit-logs/filters'),
  });
}

// ========== СТОЛЫ И ЗАЛЫ ==========
export function useTablesOverview() {
  return useQuery({
    queryKey: ['admin', 'tables', 'overview'],
    queryFn: () =>
      get<{ hallsCount: number; tablesCount: number; activeTablesCount: number; occupiedCount: number }>(
        '/admin/tables/overview',
      ),
  });
}
export function useAdminHalls() {
  return useQuery({ queryKey: ['admin', 'halls'], queryFn: () => get<AdminHall[]>('/admin/halls') });
}

export function useFloorPlanMutations() {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ id, version, tables }: { id: string; version: number; tables: FloorPlanTable[] }) =>
      (await api.put<{ floorPlan: FloorPlanTable[]; floorPlanVersion: number }>(`/admin/halls/${id}/floor-plan`, { version, tables })).data,
    onSuccess: (plan, { id }) => {
      qc.setQueryData<AdminHall[]>(['admin', 'halls'], (halls) => halls?.map((hall) =>
        hall.id === id && (hall.floorPlanVersion ?? 0) <= plan.floorPlanVersion ? { ...hall, ...plan } : hall));
      void qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
      void qc.invalidateQueries({ queryKey: ['halls'] });
    },
  });
  const setMode = useMutation({
    mutationFn: (useFloorPlan: boolean) => api.put('/admin/tables/floor-plan-mode', { useFloorPlan }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }),
  });
  return { save, setMode };
}

export function useHallMutations() {
  const invalidate = useInvalidate([['admin', 'halls'], ['admin', 'tables', 'overview'], ['halls']]);
  const create = useMutation({
    mutationFn: (b: { name: string; useFloorPlan?: boolean | null }) => api.post('/admin/halls', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string; name?: string; isActive?: boolean; useFloorPlan?: boolean | null }) =>
      api.patch(`/admin/halls/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/halls/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

type TablePlacement = Omit<FloorPlanTable, 'tableId'> & { version: number };
export type TableChange = {
  id: string; userName: string | null; description: string | null;
  oldValue: Record<string, unknown> | null; newValue: Record<string, unknown> | null; createdAt: string;
};
export function useTableChanges(id: string | undefined) {
  return useQuery({
    queryKey: ['admin', 'table-changes', id],
    queryFn: () => get<TableChange[]>(`/admin/tables/${id}/changes`),
    enabled: !!id,
  });
}

export function useTableMutations() {
  const qc = useQueryClient();
  const invalidate = useInvalidate([['admin', 'halls'], ['admin', 'tables', 'overview'], ['admin', 'table-changes'], ['halls']]);
  const create = useMutation({
    mutationFn: (b: { hallId: string; number?: number; name?: string | null; seats: number; placement?: TablePlacement }) =>
      api.post('/admin/tables', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string; number?: number; name?: string | null; seats?: number; isActive?: boolean; placement?: TablePlacement }) =>
      api.patch(`/admin/tables/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/tables/${id}`).then((r) => r.data),
    onSuccess: (_result, tableId) => {
      // Стол исчезает из списка сразу, не дожидаясь повторного запроса.
      // Сервер при наличии истории деактивирует стол, поэтому он больше не
      // должен отображаться среди действующих столов владельца.
      qc.setQueryData<AdminHall[]>(['admin', 'halls'], (halls) =>
        halls?.map((hall) => ({
          ...hall,
          tables: hall.tables.filter((table) => table.id !== tableId),
        })),
      );
      invalidate();
    },
  });
  return { create, update, remove };
}

// ========== МЕНЮ ==========
export function useMenuOverview() {
  return useQuery({
    queryKey: ['admin', 'menu', 'overview'],
    queryFn: () =>
      get<{ dishesCount: number; categoriesCount: number; activeDishesCount: number; avgPrice: number }>(
        '/admin/menu/overview',
      ),
  });
}
export function useAdminCategories(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'categories'],
    queryFn: () => get<AdminCategory[]>('/admin/categories'),
    enabled,
  });
}
export function useAdminDishes(categoryId: string, search: string, enabled = true) {
  const q = new URLSearchParams();
  if (categoryId) q.set('categoryId', categoryId);
  if (search) q.set('search', search);
  return useQuery({
    queryKey: ['admin', 'dishes', categoryId, search],
    queryFn: () => get<AdminDish[]>(`/admin/dishes?${q.toString()}`),
    enabled,
  });
}

export function useAdminGoods(enabled: boolean, includeCosts: boolean) {
  return useQuery({
    queryKey: includeCosts ? ['admin', 'warehouse', 'goods-cost-columns'] : ['admin', 'dishes', 'goods'],
    queryFn: () => get<AdminGood[]>(includeCosts ? '/admin/menu/goods?costs=true' : '/admin/menu/goods'),
    enabled,
  });
}

const menuCategoryQueries = [
  ['admin', 'categories'], ['admin', 'menu', 'overview'], ['admin', 'dishes'], ['admin', 'sets'],
  ['admin', 'category-trash'], ['admin', 'recipe-trash'], ['admin', 'warehouse'], ['categories'], ['dishes'],
];

export function useCategoryTrash() {
  const invalidate = useInvalidate(menuCategoryQueries);
  const list = useQuery({
    queryKey: ['admin', 'category-trash'],
    queryFn: () => get<Array<{ id: string; name: string; archivedAt: string; itemCount: number; parentInTrash: string | null }>>('/admin/categories/trash'),
  });
  const restore = useMutation({
    mutationFn: (id: string) => api.post(`/admin/categories/${encodeURIComponent(id)}/restore`),
    onSuccess: invalidate,
  });
  return { list, restore };
}

type CategoryMutationInput = MenuCategoryInput & Pick<AdminCategory, 'coverColor'>;
export function useCategoryMutations() {
  const qc = useQueryClient();
  const invalidate = useInvalidate(menuCategoryQueries);
  const create = useMutation({
    mutationFn: (b: CategoryMutationInput) =>
      api.post<Omit<AdminCategory, '_count'>>('/admin/categories', b).then((r) => r.data),
    onSuccess: async (category) => {
      await qc.cancelQueries({ queryKey: ['admin', 'categories'], exact: true });
      qc.setQueryData<AdminCategory[]>(['admin', 'categories'], (categories = []) => [
        ...categories.filter(({ id }) => id !== category.id), { ...category, _count: { dishes: 0 } },
      ]);
      invalidate();
    },
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: Partial<CategoryMutationInput> & { id: string; isActive?: boolean; sortOrder?: number; position?: number }) =>
      api.patch(`/admin/categories/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ id, strategy, targetCategoryId }: { id: string; strategy?: 'move' | 'delete'; targetCategoryId?: string }) =>
      api.delete(`/admin/categories/${id}`, { data: { strategy, targetCategoryId } }).then((r) => r.data),
    onSuccess: invalidate,
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.patch('/admin/categories/reorder', { ids }).then((r) => r.data),
    onSuccess: invalidate,
  });
  const moveDishes = useMutation({
    mutationFn: (b: { fromCategoryId: string; toCategoryId: string }) =>
      api.post('/admin/categories/move-dishes', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove, reorder, moveDishes };
}

export interface DishInput {
  name: string;
  categoryId: string;
  price?: number;
  description?: string;
  discountType?: 'none' | 'percent' | 'fixed';
  discountValue?: number;
  isAvailable?: boolean;
  isWeighted?: boolean;
  weightedMeasure?: 'weight' | 'volume';
  weightedPriceBase?: number;
  excludeFromDiscounts?: boolean;
  isActive?: boolean;
  trackInventory?: boolean;
  stock?: number;
  initialStock?: number;
  unit?: string;
  prepStation?: PrepStation | null;
  voiceName?: string | null;
  variants?: { id?: string; name: string; price: number; stock?: number; initialStock?: number; unit?: string }[];
  // Фото: data URL (новое) или '' для удаления. Не передавать — оставить как есть.
  imageUrl?: string;
}
export function useDishMutations() {
  const qc = useQueryClient();
  const invalidate = useInvalidate([['admin', 'dishes'], ['admin', 'menu', 'overview'], ['admin', 'warehouse']]);
  const create = useMutation({
    mutationFn: (b: DishInput) => api.post('/admin/dishes', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string } & Partial<DishInput>) =>
      api.patch(`/admin/dishes/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/dishes/${id}`).then((r) => r.data),
    onSuccess: (_result, id) => {
      qc.setQueriesData<AdminDish[]>({ queryKey: ['admin', 'dishes'] }, (dishes) => dishes?.filter((dish) => dish.id !== id));
      invalidate();
    },
  });
  return { create, update, remove };
}

export function useRecipeTrash() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['admin', 'recipe-trash'],
    queryFn: () => get<Array<{ id: string; name: string; archivedAt: string; prepStation: string;
      category: { id: string; name: string } }>>('/admin/menu/recipes/trash'),
  });
  const restore = useMutation({
    mutationFn: (id: string) => api.post('/admin/menu/recipes/' + id + '/restore'),
    onSuccess: () => Promise.all([['admin', 'recipe-trash'], ['admin', 'dishes'], ['admin', 'warehouse'], ['admin', 'categories'],
      ['admin', 'menu', 'overview']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
  return { list, restore };
}

// ---------- Сеты ----------
export interface SetComponentInput {
  dishId: string;
  dishVariantId?: string;
  quantity?: number;
  removable?: boolean;
  replaceable?: boolean;
}
export interface SetInput {
  taxId?: string | null;
  taxExempt?: boolean;
  name: string;
  price: number;
  prepStation?: PrepStation | null;
  components: SetComponentInput[];
}
export function useAdminSets() {
  return useQuery({
    queryKey: ['admin', 'sets'],
    queryFn: () => get<AdminDish[]>('/admin/sets'),
  });
}
export function useSetMutations() {
  const invalidate = useInvalidate([
    ['admin', 'sets'],
    ['admin', 'dishes'],
    ['admin', 'menu', 'overview'],
    ['admin', 'categories'],
  ]);
  const create = useMutation({
    mutationFn: (b: SetInput) => api.post('/admin/sets', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string } & Partial<SetInput> & { isActive?: boolean }) =>
      api.patch(`/admin/sets/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/sets/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

// ========== ПЕРСОНАЛ ==========
export function useStaffOverview() {
  return useQuery({
    queryKey: ['admin', 'staff', 'overview'],
    queryFn: () =>
      get<{
        totalStaff: number;
        adminsCount: number;
        waitersCount: number;
        kitchenCount: number;
        onShiftCount: number;
      }>('/admin/staff/overview'),
  });
}

export function useWaiterReport(period: 'today' | 'week' | 'month', date?: string) {
  const q = new URLSearchParams();
  q.set('period', period);
  if (date) q.set('date', date);
  return useQuery({
    queryKey: ['admin', 'staff', 'waiter-report', period, date],
    queryFn: () => get<WaiterReportItem[]>(`/admin/staff/waiter-report?${q.toString()}`),
  });
}

export function useWaiterOrdersReport(waiterId: string, from: string, to: string) {
  const q = new URLSearchParams({ waiterId, from, to });
  return useQuery({
    queryKey: ['admin', 'staff', 'waiter-orders-report', waiterId, from, to],
    queryFn: () => get<WaiterOrdersReportResponse>(`/admin/staff/waiter-orders-report?${q.toString()}`),
    enabled: Boolean(waiterId && from && to),
  });
}
// ---------- Отчёт по сменам ----------
export interface ShiftReportItem {
  name: string;
  qty: number;
  amount: number;
  /** Состав сета (если позиция — сет): что входит и сколько. */
  components?: { name: string; qty: number }[];
}
export interface ShiftReportCategory {
  categoryId: string;
  name: string;
  qty: number;
  amount: number;
  items: ShiftReportItem[];
}
export interface ShiftReportCancellation {
  time: string;
  name: string;
  amount: number;
  reason: string;
}
export interface ShiftReportRow {
  waiterId: string;
  name: string;
  role: Role;
  /** Развёрнутый отчёт по смене (касса, разбивка, отмены) — только для официантов. */
  isWaiter: boolean;
  shiftStart: string | null;
  shiftEnd: string | null;
  shiftOpen: boolean;
  durationMin: number | null;
  turnover: number;
  cashDue: number;
  cashHanded: number;
  cashHandover?: boolean;
  cashReceivedAt?: string | null;
  difference: number;
  categories: ShiftReportCategory[];
  cancellations: ShiftReportCancellation[];
}

export function useShiftReport(date: string, enabled = true) {
  const q = new URLSearchParams();
  if (date) q.set('date', date);
  return useQuery({
    queryKey: ['admin', 'staff', 'shift-report', date],
    queryFn: () => get<ShiftReportRow[]>(`/admin/staff/shift-report?${q.toString()}`),
    enabled,
  });
}

export type ShiftHistoryPeriod = 'today' | 'week' | 'month' | 'custom';
export type ShiftHistoryStatus = 'active' | 'closed' | 'unclosed';
export interface ShiftHistoryFilters {
  period: ShiftHistoryPeriod;
  from?: string;
  to?: string;
  employeeId?: string;
  role?: Role | '';
}
export interface ShiftHistoryOrder {
  id: string;
  orderNumber: string;
  amount: number;
}
export interface ShiftHistoryRow {
  id: string;
  employeeId: string;
  employeeName: string;
  role: Role;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
  durationMin: number;
  status: ShiftHistoryStatus;
  closedBy: string | null;
  adminComment: string | null;
  changes?: {
    id: string;
    at: string;
    actorName: string | null;
    kind: 'correction' | 'manual-close' | 'self-close' | 'auto-close' | 'cash-close';
    reason: string | null;
    oldTime: { startedAt: string; endedAt: string | null };
    newTime: { startedAt: string; endedAt: string | null };
  }[];
  ordersCount: number;
  turnover: number;
  orders: ShiftHistoryOrder[];
}
export interface ShiftHistoryResponse {
  items: ShiftHistoryRow[];
  summary: {
    shiftsCount: number;
    totalDurationMin: number;
    activeCount: number;
    unclosedCount?: number;
  };
  range: { from: string; to: string };
}

export function useShiftHistory(filters: ShiftHistoryFilters, enabled = true) {
  const q = new URLSearchParams();
  q.set('period', filters.period);
  if (filters.from) q.set('from', filters.from);
  if (filters.to) q.set('to', filters.to);
  if (filters.employeeId) q.set('employeeId', filters.employeeId);
  if (filters.role) q.set('role', filters.role);
  return useQuery({
    queryKey: ['admin', 'staff', 'shift-history', filters],
    queryFn: () => get<ShiftHistoryResponse>(`/admin/staff/shift-history?${q.toString()}`),
    enabled,
  });
}

export function useShiftHistoryActions() {
  const invalidate = useInvalidate([['admin', 'staff'], ['admin', 'finance']]);
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; startedAt?: string; endedAt?: string | null; expectedUpdatedAt?: string; reason?: string }) =>
      api.patch(`/admin/staff/shift-history/${id}`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const close = useMutation({
    mutationFn: (id: string) => api.post(`/admin/staff/shift-history/${id}/close`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { update, close };
}

const staffListKey = ['admin', 'staff', 'list'];

export function useStaff(role: string, search: string) {
  const q = new URLSearchParams();
  if (role) q.set('role', role);
  if (search) q.set('search', search);
  return useQuery({
    queryKey: [...staffListKey, role, search],
    queryFn: () => get<StaffMember[]>(`/admin/staff?${q.toString()}`),
  });
}
export function useReportEmployees(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'staff', 'report-employees'],
    queryFn: () => get<Pick<StaffMember, 'id' | 'name' | 'role'>[]>('/admin/staff/report-employees'),
    enabled,
  });
}
export interface StaffInput {
  prepStation?: string | null;
  positionId?: string | null;
  name: string;
  phone: string;
  role?: Role;
  password?: string;
  /** Four digits; an empty string takes the PIN away. */
  pin?: string;
  isActive?: boolean;
}
export function useStaffMutations() {
  const qc = useQueryClient();
  const invalidate = useInvalidate([['admin', 'staff'], ['admin', 'positions'], ['admin', 'finance']]);
  const create = useMutation({
    mutationFn: (b: StaffInput) => api.post('/admin/staff', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string } & Partial<StaffInput>) =>
      api.patch(`/admin/staff/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/staff/${id}`),
    onSuccess: (_, id) => {
      qc.setQueriesData<StaffMember[]>({ queryKey: staffListKey }, (staff) => staff?.filter((member) => member.id !== id));
      invalidate();
    },
  });
  return { create, update, remove };
}

// ========== ПЕЧАТЬ ЧЕКА ==========
export function useReceiptPrintRequests(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'receipt-prints'],
    enabled,
    queryFn: () => get<ReceiptPrintRequest[]>('/receipt-prints'),
    refetchInterval: 60_000,
  });
}

export function useReceiptPrintActions() {
  const invalidate = useInvalidate([['admin', 'receipt-prints']]);
  const approve = useMutation({
    mutationFn: (id: string) => api.post<ReceiptPrintRequest>(`/receipt-prints/${id}/approve`).then((r) => r.data),
    onSuccess: invalidate,
  });
  const printed = useMutation({
    mutationFn: (id: string) => api.post<ReceiptPrintRequest>(`/receipt-prints/${id}/printed`).then((r) => r.data),
    onSuccess: invalidate,
  });
  const reject = useMutation({
    mutationFn: (id: string) => api.post<ReceiptPrintRequest>(`/receipt-prints/${id}/reject`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { approve, printed, reject };
}
