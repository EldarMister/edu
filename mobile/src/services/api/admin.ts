import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { applyOrderStatusToCache } from '@/utils/orderCache';
import type { EmployeePermissions, FloorPlanTable, Order, OrderStatus, PaymentMethod, PrepStation, Role, TableStatus } from '@/types';

const get = async <T,>(url: string) => (await api.get<T>(url)).data;

function useInvalidate(keys: string[][]) {
  const qc = useQueryClient();
  return () => keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
}

// ---------- Статистика (порт PWA features/admin/api useStatistics) ----------
export type StatsPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';
type StatisticsRange = { period: StatsPeriod; from?: string; to?: string };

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

function statisticsQuery(params: StatisticsRange) {
  // Query строим вручную (URLSearchParams в RN ненадёжен).
  const parts = [`period=${params.period}`];
  if (params.from) parts.push(`from=${encodeURIComponent(params.from)}`);
  if (params.to) parts.push(`to=${encodeURIComponent(params.to)}`);
  return parts.join('&');
}

export function useStatistics(params: StatisticsRange, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'stats', params],
    queryFn: () => get<StatsDashboard>(`/admin/statistics?${statisticsQuery(params)}`),
    enabled,
  });
}

export interface StatisticsReports {
  range: { from: string | null; to: string | null };
  // Cost and profit by day came with PWA dev 848e0698: an older server leaves them out.
  sales: { date: string; paidAmount: number; refundedAmount: number; revenue: number; orders: number; avgCheck: number; discount: number; serviceCharge?: number;
    cost?: number | null; partialCost?: number | null; profit?: number | null; partialProfit?: number | null }[];
  payments: { date: string; orders: number; cash: number; card: number; qr: number; other: number; total: number }[];
  products: {
    id: string; name: string; categoryId: string; category: string; waiterId: string; waiter: string;
    quantity: number; gross: number; discount: number; revenue: number; cost: number | null; profit: number | null;
    productKey?: string; variantKey?: string; baseName?: string; costBasis?: number | null; profitBasis?: number | null;
    partialCost?: number | null; partialProfit?: number | null;
  }[];
  /** An older server leaves the report on modifiers out. */
  modifiers?: { id: string; name: string; set: string | null; quantity: number; revenue: number;
    cost: number | null; partialCost: number | null; profit: number | null; partialProfit: number | null }[];
  categories: { id: string; name: string; quantity: number; revenue: number; cost: number | null; tax?: number | null; profit: number | null; partialProfit?: number | null }[];
  staff: { id: string; name: string; revenue: number; orders: number; avgCheck: number; avgSeconds: number | null; profit: number | null; partialProfit?: number | null }[];
}

// ---------- Обзор статистики (порт PWA useStatisticsOverview, GET /admin/statistics/overview — есть только на dev-сервере) ----------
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
export function useStatisticsOverview(range: { from?: string; to?: string }, enabled = true) {
  const parts: string[] = [];
  if (range.from) parts.push(`from=${encodeURIComponent(range.from)}`);
  if (range.to) parts.push(`to=${encodeURIComponent(range.to)}`);
  const query = parts.join('&');
  return useQuery({
    queryKey: ['admin', 'stats', 'overview', query],
    queryFn: () => get<StatisticsOverview>(`/admin/statistics/overview?${query}`),
    enabled,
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
  const parts: string[] = [];
  if (range.from) parts.push(`from=${encodeURIComponent(range.from)}`);
  if (range.to) parts.push(`to=${encodeURIComponent(range.to)}`);
  const query = parts.join('&');
  return useQuery({
    queryKey: ['admin', 'finance', 'expenses', query],
    queryFn: () => get<StatisticsExpenses>(`/admin/statistics/expenses?${query}`),
    enabled,
  });
}

export function useStatisticsReports(params: StatisticsRange, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'stats', 'reports', params],
    queryFn: () => get<StatisticsReports>(`/admin/statistics/reports?${statisticsQuery(params)}`),
    enabled,
  });
}

export type ReconStatus = 'matched' | 'not_found' | 'needs_review' | 'amount_mismatch' | 'extra';
export interface ReconRow {
  orderId: string | null;
  orderNumber: string | null;
  orderTime: string | null;
  posAmount: number | null;
  bankAmount: number | null;
  bankTime: string | null;
  timeDiffSec: number | null;
  paymentMethod: string | null;
  waiter: string | null;
  status: ReconStatus;
  comment: string | null;
}
export interface ReconResult {
  stats: { paidCount: number; matched: number; notFound: number; needsReview: number; amountMismatch: number };
  rows: ReconRow[];
}
export function useReconcilePayments() {
  return useMutation({
    mutationFn: async ({ uri, name, mimeType, from, to, toleranceMin = 3 }: { uri: string; name: string; mimeType?: string | null; from: string; to: string; toleranceMin?: number }) => {
      const form = new FormData();
      form.append('file', { uri, name, type: mimeType || 'application/octet-stream' } as any);
      form.append('from', from);
      form.append('to', to);
      form.append('toleranceMin', String(toleranceMin));
      return (await api.post<ReconResult>('/admin/reconciliation', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
    },
  });
}

// ---------- Заказы (порт PWA features/admin/api) ----------
export interface AdminOrdersPage {
  items: Order[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}
export interface OrdersFilter {
  tab: string;
  search: string;
  dateFrom?: string;
  dateTo?: string;
  paymentMethod?: string;
  orderType?: string;
  waiterId?: string;
  /** PWA: the paid tab filters and shows closing time. */
  dateField?: 'closed';
  comments?: 'with' | 'without';
  /** PWA: order source names (named order sources), comma-separated. */
  sourceName?: string;
  sort?: 'default' | 'date' | 'amount';
  sortDirection?: 'asc' | 'desc';
}
export interface OrdersSummary {
  total: number;
  paid: number;
  unpaid: number;
  cancelled: number;
  revenue: number;
  tenderRevenue?: number | null;
}
export interface StaffMember {
  prepStation?: string | null;
  positionId?: string | null;
  positionName?: string | null;
  id: string;
  name: string;
  phone: string;
  /** Login used for sign-in; the staff search also matches it (PWA). */
  login?: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
  onShift: boolean;
  canManage?: boolean;
  /** Whether the employee has a PIN for a locked register; the PIN itself never leaves the server. */
  hasPin?: boolean;
  permissions?: EmployeePermissions;
}
export interface FiscalResult {
  success: boolean;
  simulated?: boolean;
  fiscalReceiptNumber?: string;
  fiscalSign?: string;
  qrCode?: string;
  error?: string;
}

const orderRegisters = {
  admin: { path: '/admin/orders', key: ['admin', 'orders'] },
  terminal: { path: '/terminal/orders', key: ['orders', 'register'] },
} as const;
type OrderRegisterScope = keyof typeof orderRegisters;

function ordersQuery(params: Partial<OrdersFilter>): string {
  const parts: string[] = [];
  if (params.tab && params.tab !== 'all') parts.push(`tab=${encodeURIComponent(params.tab)}`);
  if (params.search) parts.push(`search=${encodeURIComponent(params.search)}`);
  if (params.dateFrom) parts.push(`dateFrom=${params.dateFrom}`);
  if (params.dateTo) parts.push(`dateTo=${params.dateTo}`);
  if (params.orderType) parts.push(`orderType=${encodeURIComponent(params.orderType)}`);
  if (params.paymentMethod) parts.push(`paymentMethod=${params.paymentMethod}`);
  if (params.waiterId) parts.push(`waiterId=${params.waiterId}`);
  if (params.dateField) parts.push(`dateField=${params.dateField}`);
  if (params.comments) parts.push(`comments=${params.comments}`);
  if (params.sourceName) parts.push(`sourceName=${encodeURIComponent(params.sourceName)}`);
  if (params.sort && params.sort !== 'default') parts.push(`sort=${params.sort}`);
  if (params.sortDirection) parts.push(`sortDirection=${params.sortDirection}`);
  return parts.join('&');
}

/** Бесконечная подгрузка заказов (длинный список). */
export function useAdminOrdersInfinite(filters: OrdersFilter, scope: OrderRegisterScope = 'admin') {
  const PAGE_SIZE = 30;
  const register = orderRegisters[scope];
  return useInfiniteQuery({
    queryKey: [...register.key, 'infinite', filters],
    refetchInterval: scope === 'terminal' ? 10_000 : false,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const base = ordersQuery(filters);
      const q = `${base ? `${base}&` : ''}page=${pageParam}&pageSize=${PAGE_SIZE}`;
      return get<AdminOrdersPage>(register.path + '?' + q);
    },
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
  });
}

/** Сводка по фильтрам журнала без сортировки и пагинации (PWA useOrdersSummary). */
export function useOrdersSummary(params: Omit<OrdersFilter, 'sort' | 'sortDirection' | 'tab'> & { tab?: string }, scope: OrderRegisterScope = 'admin') {
  const q = ordersQuery(params);
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'summary', params],
    refetchInterval: scope === 'terminal' ? 10_000 : false,
    queryFn: () => get<OrdersSummary>(register.path + '/summary' + (q ? '?' + q : '')),
  });
}

/** XLSX of every check matching the register filters, optionally with check lines (PWA downloadOrdersWorkbook). */
export function ordersWorkbookUrl(filters: Partial<OrdersFilter>, includeDetails: boolean) {
  const query = ordersQuery(filters);
  const details = includeDetails ? 'includeDetails=true' : '';
  return '/admin/orders/export.xlsx' + (query || details ? '?' + [query, details].filter(Boolean).join('&') : '');
}

export function useOrderWaiters(scope: OrderRegisterScope = 'admin') {
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'waiters'],
    queryFn: () => get<{ id: string; name: string }[]>(register.path + '/waiters'),
  });
}

/** PWA useReceiptSourceNames: the source names receipts were taken under, for the «Название источника» filter. */
export function useReceiptSourceNames(scope: OrderRegisterScope = 'admin') {
  const register = orderRegisters[scope];
  return useQuery({
    queryKey: [...register.key, 'source-names'],
    queryFn: () => get<string[]>(register.path + '/source-names'),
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

export function useReportEmployees(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'staff', 'report-employees'],
    queryFn: () => get<Pick<StaffMember, 'id' | 'name' | 'role'>[]>('/admin/staff/report-employees'),
    enabled,
  });
}

export function useStaff(role: string, search: string) {
  const parts: string[] = [];
  if (role) parts.push(`role=${role}`);
  if (search) parts.push(`search=${encodeURIComponent(search)}`);
  const q = parts.join('&');
  return useQuery({
    queryKey: ['admin', 'staff', role, search],
    queryFn: () => get<StaffMember[]>(`/admin/staff${q ? `?${q}` : ''}`),
  });
}

// ---------- Персонал: CRUD + отчёт по сменам (порт PWA) ----------
export interface StaffInput {
  prepStation?: string | null;
  positionId: string;
  name: string;
  phone: string;
  password?: string;
  /** Four digits; an empty string takes the PIN away. */
  pin?: string;
  isActive?: boolean;
}
export function useStaffMutations() {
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
    mutationFn: (id: string) => api.delete(`/admin/staff/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

export interface ShiftReportItem {
  name: string;
  qty: number;
  amount: number;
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
  return useQuery({
    queryKey: ['admin', 'staff', 'shift-report', date],
    enabled,
    queryFn: () => get<ShiftReportRow[]>(`/admin/staff/shift-report${date ? `?date=${date}` : ''}`),
  });
}
export function useSetCashHanded() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { waiterId: string; date?: string; cashHanded: number }) =>
      api.post('/admin/staff/cash-handed', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-report'] }),
  });
}

export type ShiftHistoryPeriod = 'today' | 'week' | 'month' | 'custom';
export type ShiftHistoryStatus = 'active' | 'unclosed' | 'closed';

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
  updatedAt?: string;
  durationMin: number;
  status: ShiftHistoryStatus;
  closedBy: string | null;
  adminComment: string | null;
  changes?: ShiftHistoryChange[];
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
export interface ShiftHistoryChange {
  id: string;
  at: string;
  actorName: string | null;
  kind: 'correction' | 'manual-close' | 'self-close' | 'auto-close' | 'cash-close';
  reason: string | null;
  oldTime: { startedAt: string; endedAt: string | null };
  newTime: { startedAt: string; endedAt: string | null };
}

function shiftHistoryQuery(filters: ShiftHistoryFilters): string {
  const parts = [`period=${filters.period}`];
  if (filters.from) parts.push(`from=${filters.from}`);
  if (filters.to) parts.push(`to=${filters.to}`);
  if (filters.employeeId) parts.push(`employeeId=${encodeURIComponent(filters.employeeId)}`);
  if (filters.role) parts.push(`role=${filters.role}`);
  return parts.join('&');
}

export function useShiftHistory(filters: ShiftHistoryFilters, enabled = true) {
  const q = shiftHistoryQuery(filters);
  return useQuery({
    queryKey: ['admin', 'staff', 'shift-history', filters],
    enabled,
    queryFn: () => get<ShiftHistoryResponse>(`/admin/staff/shift-history?${q}`),
  });
}

export function useShiftHistoryActions() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-history'] });
    qc.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-report'] });
  };
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; startedAt?: string; endedAt?: string | null; expectedUpdatedAt?: string; reason?: string }) =>
      api.patch(`/admin/staff/shift-history/${id}`, body).then((r) => r.data),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['admin', 'finance'] });
    },
  });
  const close = useMutation({
    mutationFn: (id: string) => api.post(`/admin/staff/shift-history/${id}/close`).then((r) => r.data),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['admin', 'finance'] });
    },
  });
  return { update, close };
}

// ---------- Журнал действий (аудит, порт PWA) ----------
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
export interface AuditQueryParams {
  from?: string;
  to?: string;
  userId?: string;
  actionType?: string;
  page: number;
}
export function useAuditLogs(params: AuditQueryParams) {
  const parts: string[] = [];
  if (params.from) parts.push(`from=${params.from}`);
  if (params.to) parts.push(`to=${params.to}`);
  if (params.userId) parts.push(`userId=${params.userId}`);
  if (params.actionType) parts.push(`actionType=${params.actionType}`);
  parts.push(`page=${params.page}`, 'limit=50');
  return useQuery({
    queryKey: ['audit', 'list', params],
    queryFn: () => get<AuditLogPage>(`/audit-logs?${parts.join('&')}`),
  });
}
export function useAuditFilters() {
  return useQuery({ queryKey: ['audit', 'filters'], queryFn: () => get<AuditFilterOptions>('/audit-logs/filters') });
}

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason?: string }) =>
      api.post<Order>(`/orders/${orderId}/cancel`, { reason }).then((r) => r.data),
    onSuccess: (order) => {
      applyOrderStatusToCache(qc, order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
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
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

/** Повторить пробитие фискального чека ККМ по заказу. */
export function useRetryFiscal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) => api.post<FiscalResult>(`/fiscal/orders/${orderId}/retry`).then((r) => r.data),
    onSuccess: (_data, orderId) => {
      qc.invalidateQueries({ queryKey: ['admin', 'orders', 'detail', orderId] });
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}

export function useFiscalizeForPrint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) => api.post<FiscalResult | null>(`/fiscal/orders/${orderId}/print`).then((r) => r.data),
    onSuccess: (_data, id) => qc.invalidateQueries({ queryKey: ['admin', 'orders', 'detail', id] }),
  });
}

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
    },
  });
}


export interface WaiterOrdersReportItem {
  id: string; orderId: string; orderedAt: string; servedAt: string; orderNumber: string; tableNumber: number;
  /** Payment time and the employee who took the order (all-staff report). */
  paidAt: string; waiterId: string; waiterName: string;
  dishName: string; categoryName: string; station: string; quantity: number; unitPrice: number; amount: number;
}
/** A number of checks with their money, as the detailed staff report counts it by day, hour and kind of order. */
export interface StaffReportTally { checks: number; amount: number; dishes: number; averageCheck: number }
/** An employee in the detailed staff report. Orders of the QR menu that no waiter took are the row with id «qr». */
export interface StaffReportWaiter {
  id: string; name: string; checks: number; amount: number; share: number; averageCheck: number; dishes: number;
  discount: number; service: number; refunded: number; cash: number; card: number; qr: number; other: number;
  averagePaymentSeconds: number; openOrders: number; openAmount: number;
  /** What the employee earned from the orders by the percent rates of the payroll. */
  salary: number;
}
export type StaffReportOrderKind = 'dine_in' | 'delivery' | 'pickup';
/** A paid check of the period. All sums are net of refunds. */
export interface StaffReportCheck {
  id: string; orderNumber: string; waiterId: string; waiterName: string; tableNumber: number; kind: StaffReportOrderKind;
  openedAt: string; paidAt: string; seconds: number; dishes: number; discount: number; service: number;
  deliveryFee: number; refunded: number; amount: number; method: 'cash' | 'card' | 'qr' | 'mixed' | null;
}
export interface WaiterOrdersReportResponse {
  waiter: { id: string; name: string }; range: { from: string; to: string }; items: WaiterOrdersReportItem[];
  summary: { ordersCount: number; dishesCount: number; amount: number; averagePaymentSeconds?: number };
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
export function useWaiterOrdersReport(waiterId: string, from: string, to: string) {
  return useQuery({ queryKey: ['admin', 'staff', 'waiter-orders-report', waiterId, from, to], queryFn: () => get<WaiterOrdersReportResponse>(`/admin/staff/waiter-orders-report?waiterId=${encodeURIComponent(waiterId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`), enabled: Boolean(waiterId && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) });
}

// ---------- Столы и залы (порт PWA) ----------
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
  useFloorPlan?: boolean | null;
  floorPlan?: FloorPlanTable[] | null;
  floorPlanVersion?: number;
  tables: AdminTableItem[];
}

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
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ id, ...body }: { id: string; version: number; tables: FloorPlanTable[] }) =>
      (await api.put<{ floorPlan: FloorPlanTable[]; floorPlanVersion: number }>(`/admin/halls/${id}/floor-plan`, body)).data,
    onSuccess: async (result, { id }) => {
      queryClient.setQueryData<AdminHall[]>(['admin', 'halls'], (halls) =>
        halls?.map((hall) => hall.id === id ? { ...hall, ...result } : hall));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'halls'] }),
        queryClient.invalidateQueries({ queryKey: ['halls'] }),
      ]);
    },
  });
  const setMode = useMutation({
    mutationFn: (useFloorPlan: boolean) => api.put('/admin/tables/floor-plan-mode', { useFloorPlan }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings'] }),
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
    mutationFn: ({ id, ...b }: { id: string; hallId?: string; number?: number; name?: string | null; seats?: number; isActive?: boolean; placement?: TablePlacement }) =>
      api.patch(`/admin/tables/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/tables/${id}`).then((r) => r.data),
    onSuccess: (_result, tableId) => {
      // Стол исчезает из списка сразу, не дожидаясь повторного запроса.
      qc.setQueryData<AdminHall[]>(['admin', 'halls'], (halls) =>
        halls?.map((hall) => ({ ...hall, tables: hall.tables.filter((table) => table.id !== tableId) })));
      invalidate();
    },
  });
  return { create, update, remove };
}

// ---------- Меню: категории, блюда, сеты (порт PWA) ----------
export interface AdminCategory {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  prepStation: PrepStation;
  taxId?: string | null;
  parentId?: string | null;
  taxMode?: 'inherit' | 'none' | 'explicit';
  imageUrl?: string | null;
  /** Order sources where the category is hidden or shown (newer servers). */
  sourceRules?: { sourceId: string; visible: boolean }[];
  _count: { dishes: number };
}
export type MenuCategoryInput = { name: string; prepStation?: PrepStation; parentId?: string | null;
  taxMode?: AdminCategory['taxMode']; taxId?: string | null; imageUrl?: string; sourceRules?: { sourceId: string; visible: boolean }[] };
export interface AdminDishVariant {
  id: string;
  name: string;
  price: string;
  sortOrder: number;
  stock?: number;
  initialStock?: number;
  unit?: string;
  stockIngredientId?: string | null;
  /** Own price per order source; omitted by older servers. */
  sourcePrices?: { sourceId: string; price: string | number | null }[];
}
export interface AdminSetComponent {
  id: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
  dishVariantId?: string | null;
  dishVariant?: { id: string; name: string; price: string; dish: { id: string; name: string } } | null;
  dish?: { id: string; name: string; price: string } | null;
}
export interface AdminDish {
  id: string;
  catalogKind?: 'goods' | 'recipe';
  recipeVersion?: number;
  hasDirectStock?: boolean;
  stockIngredientId?: string | null;
  name: string;
  description: string | null;
  price: string;
  categoryId: string;
  category: { id: string; name: string; taxId?: string | null };
  taxId?: string | null;
  taxExempt?: boolean;
  discountType: 'none' | 'percent' | 'fixed';
  discountValue: string;
  isAvailable: boolean;
  isWeighted?: boolean;
  weightedMeasure?: 'weight' | 'volume';
  weightedPriceBase?: number;
  // «Не участвует в скидках»: акции при оплате не снижают цену. A server older than the flag omits it.
  excludeFromDiscounts?: boolean;
  isActive: boolean;
  cookingTime: number | null;
  /** Seconds part of «Время приготовления»; a server older than the field omits it. */
  cookingTimeSeconds?: number | null;
  /** Visibility and own price per order source (PWA MenuOrderSourceFields); omitted by older servers. */
  sourceRules?: { sourceId: string; visible: boolean; price: string | number | null }[];
  trackInventory?: boolean;
  stock?: number;
  initialStock?: number;
  unit?: string;
  prepStation: PrepStation | null;
  voiceName?: string | null;
  isSet?: boolean;
  setComponents?: AdminSetComponent[];
  variants: AdminDishVariant[];
  imageUrl?: string | null;
}
export interface AdminGood extends AdminDish {
  /** Purchase cost per variant, sent with ?costs=true to those who may see costs (PWA goods cost columns). */
  goodsCosts?: { variantName: string | null; foodCost: number | null; foodCostExcludingVat?: number | null;
    costKnown: boolean; markupPercent: number | null }[];
  goodsStation: PrepStation;
  goodsUnits: string[];
  goodsPrice: number;
}
export interface DishInput {
  taxId?: string | null;
  taxExempt?: boolean;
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
  imageUrl?: string;
}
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

export function useMenuOverview() {
  return useQuery({
    queryKey: ['admin', 'menu'],
    queryFn: () =>
      get<{ dishesCount: number; categoriesCount: number; activeDishesCount: number; avgPrice: number }>(
        '/admin/menu/overview',
      ),
  });
}
export function useAdminCategories(enabled = true) {
  return useQuery({ queryKey: ['admin', 'categories'], queryFn: () => get<AdminCategory[]>('/admin/categories'), enabled, gcTime: Infinity });
}
export function useAdminDishes(categoryId: string, search: string, enabled = true) {
  const parts: string[] = [];
  if (categoryId) parts.push(`categoryId=${categoryId}`);
  if (search) parts.push(`search=${encodeURIComponent(search)}`);
  const q = parts.join('&');
  return useQuery({
    queryKey: ['admin', 'dishes', categoryId, search],
    enabled,
    gcTime: !categoryId && !search ? Infinity : undefined,
    queryFn: () => get<AdminDish[]>(`/admin/dishes${q ? `?${q}` : ''}`),
  });
}
export function useAdminGoods(enabled: boolean, includeCosts = false) {
  return useQuery({ queryKey: includeCosts ? ['admin', 'menu', 'goods', 'costs'] : ['admin', 'menu', 'goods'],
    queryFn: () => get<AdminGood[]>(includeCosts ? '/admin/menu/goods?costs=true' : '/admin/menu/goods'), enabled, gcTime: Infinity });
}
export function useCategoryMutations() {
  const invalidate = useInvalidate([['categories'], ['dishes'], ['admin', 'categories'], ['admin', 'menu'], ['admin', 'dishes'],
    ['admin', 'sets'], ['admin', 'category-trash'], ['admin', 'recipe-trash'], ['admin', 'warehouse']]);
  const create = useMutation({
    mutationFn: (b: MenuCategoryInput) => api.post<Omit<AdminCategory, '_count'>>('/admin/categories', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: Partial<MenuCategoryInput> & { id: string; isActive?: boolean; sortOrder?: number; position?: number }) =>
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
  return { create, update, remove, reorder };
}
export function useDishMutations() {
  const invalidate = useInvalidate([['dishes'], ['categories'], ['admin', 'dishes'], ['admin', 'sets'], ['admin', 'menu'], ['admin', 'warehouse']]);
  const create = useMutation({
    mutationFn: (b: DishInput) => api.post('/admin/dishes', b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string } & Partial<DishInput>) => api.patch(`/admin/dishes/${id}`, b).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/dishes/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}
export function useAdminSets() {
  return useQuery({ queryKey: ['admin', 'sets'], queryFn: () => get<AdminDish[]>('/admin/sets') });
}
export function useSetMutations() {
  const invalidate = useInvalidate([['dishes'], ['categories'], ['admin', 'sets'], ['admin', 'dishes'], ['admin', 'menu'], ['admin', 'categories']]);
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
