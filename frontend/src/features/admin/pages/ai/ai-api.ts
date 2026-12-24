import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type AiAccessState = 'not_connected' | 'trial' | 'active' | 'payment_required' | 'blocked';
export type AiPlan = 'basic' | 'pro';
/** «Авто» — сервер сам выбирает модель под вопрос. */
export type AiMode = 'auto' | 'fast' | 'smart' | 'deep';
export const AI_MODES: readonly AiMode[] = ['auto', 'fast', 'smart', 'deep'];
export type AiVoiceLanguage = 'auto' | 'ky' | 'ru';
export type AiCapability = 'catalogRead' | 'stockRead' | 'costsRead' | 'menuWrite' | 'recipeContent' | 'recipeWrite' | 'ingredientCreate'
  | 'packageCreate' | 'preparationWrite' | 'invoiceImport' | 'reportSales' | 'reportStock' | 'reportPurchases' | 'reportFoodCost' | 'reportOrders' | 'financeRead';

export interface AiStatus {
  /** Раздел включён на сервере. */
  enabled: boolean;
  connected: boolean;
  state: AiAccessState;
  /** Можно ли сейчас отправить запрос, и если нет — почему. */
  allowed: boolean;
  reason: string | null;
  /** Цена в месяц, сом. */
  price: string;
  free: boolean;
  trialDays: number;
  trialEndsAt: string | null;
  paidUntil: string | null;
  /** Израсходованная часть лимита, 0–100 %. */
  usedPercent?: number;
  /** Сервер прежней версии отдаёт лимит только числом. */
  used: number;
  limit: number;
  resetsAt: string | null;
  /** Оплаченный план, который действует сейчас. */
  plan?: AiPlan | null;
  /** times — во сколько раз лимит больше, чем на «Базовом». */
  plans?: { plan: AiPlan; name: string; price: string; times?: number }[];
  pendingInvoice: { id: string; number: number; total: string; dueDate: string; plan?: AiPlan } | null;
  capabilities: Record<AiCapability, boolean>;
  /** Подключением и оплатой управляет владелец. */
  canManage: boolean;
  limits: { maxFileMb: number; maxFiles: number; maxMessageChars: number };
  /** Нет у сервера прежней версии: тогда выбора модели и голоса в чате не видно. */
  modes?: { mode: AiMode; model: string | null }[];
  voice?: { enabled: boolean; maxSeconds: number };
}

/** Израсходованная часть лимита в процентах. */
export const aiUsedPercent = (status: AiStatus) => status.usedPercent ?? (status.limit > 0 ? Math.min(100, status.used / status.limit * 100) : 0);
/** Целые проценты: 100% — только когда лимит действительно закончился. */
export const aiPercentText = (value: number) => (value > 0 && value < 1 ? '<1%' : `${Math.floor(value)}%`);

export interface AiLink { label: string; href: string }
export interface AiFile { id: string; name: string; size: number; mime: string }
export type AiUnit = 'g' | 'kg' | 'ml' | 'l' | 'pcs';

export interface AiReportColumn { key: string; label: string; kind: 'text' | 'money' | 'number' | 'percent' | 'date' }
export interface AiReport {
  kind: string;
  title: string;
  period: string | null;
  filters: string[];
  currency: string;
  timezone: string;
  columns: AiReportColumn[];
  rows: Record<string, string | number | null>[];
  totals: { label: string; value: string | number | null; kind: AiReportColumn['kind'] }[];
  totalRows: number;
  /** Данные, которых нет — это не ноль. */
  gaps: string[];
  link: AiLink;
  chart?: { type: 'bar' | 'line'; x: string; y: string };
}

export type AiBlock =
  | { type: 'choices'; options: string[] }
  | { type: 'proposal'; proposalId: string }
  | { type: 'report'; report: AiReport }
  | { type: 'attachments'; files: AiFile[] };

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status: 'done' | 'running' | 'failed';
  /** Что сервер делает прямо сейчас: «Ищу ингредиент», «Сверяю суммы накладной». */
  statusText: string | null;
  error: string | null;
  createdAt: string;
  /** Сколько готовился ответ. */
  durationMs?: number | null;
  meta?: { mode: AiMode; auto: boolean; model: string } | null;
  blocks: AiBlock[];
}

export interface CompositionRow {
  key: string;
  ingredientId: string | null;
  name: string;
  isNew: boolean;
  newUnit?: AiUnit;
  gross: number;
  net: number | null;
  unit: AiUnit;
}

export interface PreviewRow {
  key: string;
  ingredientId: string | null;
  name: string;
  isNew: boolean;
  unit: AiUnit;
  unitLabel: string;
  gross: number;
  net: number | null;
  lineCost: number | null;
  problem: string | null;
  /** Норму предложил помощник: её нужно проверить. */
  estimated: boolean;
  change?: 'added' | 'changed' | 'removed' | 'same';
  before?: { gross: number; net: number | null; unit: AiUnit; unitLabel: string } | null;
}

interface CompositionPreview {
  rows: PreviewRow[];
  foodCost: number | null;
  foodCostPercent?: number | null;
  output: { amount: number; unit: string } | null;
  costsVisible: boolean;
  problems: string[];
  notes: string[];
  estimated: boolean;
  creates: { key: string; name: string; unit: string }[];
}

export interface MenuItemPayload {
  kind: 'dish' | 'goods';
  name: string;
  categoryId: string | null;
  price: number | null;
  description: string;
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: AiUnit | null;
  instructions: string;
  estimated: boolean;
}
export interface MenuItemPreview extends CompositionPreview {
  categoryName: string | null;
  options: { categories: { id: string; name: string }[] };
}

export interface RecipeChangePayload {
  dishId: string;
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: AiUnit | null;
  instructions: string | null;
  estimated: boolean;
  touched: string[];
}
export interface RecipeChangePreview extends CompositionPreview {
  dishName: string;
  price: number;
  before: { foodCost: number | null; foodCostPercent: number | null };
  outputChange: { quantity: number; unit: string } | null;
  instructionsChange: string | null;
}

export interface StockItemPayload {
  kind: 'ingredient' | 'package' | 'packaging' | 'preparation';
  name: string;
  unit: AiUnit;
  category: string;
  packageQuantity: number | null;
  chargePrice?: number | null;
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: AiUnit | null;
  instructions: string;
  estimated: boolean;
}
export interface StockItemPreview extends CompositionPreview { unitLabel: string }

export interface InvoiceRow {
  key: string;
  sourceName: string;
  ingredientId: string | null;
  candidates: { id: string; name: string }[];
  matchSource: 'auto' | 'ai' | 'user' | null;
  quantity: number | null;
  /** g | kg | ml | l | pcs или package:<id фасовки>. */
  unit: string;
  price: number | null;
  total: number | null;
  taxRate: number | null;
  page: number | null;
  sourceText: string;
  readBy: 'ocr' | 'fallback';
  review: { field: 'name' | 'quantity' | 'unit' | 'price' | 'total' | 'match'; reason: string }[];
  /** Пользователь проверил отмеченные поля строки. */
  reviewed?: boolean;
}
export interface InvoicePayload {
  attachmentIds: string[];
  fileNames: string[];
  supplierName: string;
  supplierId: string | null;
  number: string;
  date: string;
  warehouseId: string | null;
  rows: InvoiceRow[];
  total: number | null;
  discount: number | null;
  issues: { code: string; severity: 'critical' | 'warning'; message: string }[];
  warnings: string[];
  method: string;
  fallback: { page: number; reason: string }[];
}
export interface InvoicePreview {
  rows: { key: string; ingredientName: string | null; unitLabel: string; total: number | null; problems: string[]; ready: boolean }[];
  rowsTotal: number;
  documentTotal: number | null;
  totalMatches: boolean | null;
  readyRows: number;
  reviewRows: number;
  duplicates: { reason: string; link: AiLink | null }[];
  notes: string[];
  problems: string[];
  options: {
    suppliers: { id: string; name: string }[];
    warehouses: { id: string; name: string; isDefault: boolean }[];
    packages: { id: string; name: string; unitType: 'mass' | 'volume' | 'count' }[];
  };
}

/** Действие с простой формой: поля и подписи приходят с сервера. */
export type ActionValue = string | number | boolean | null;
export interface ActionPayload { action: string; values: Record<string, ActionValue> }
export interface ActionField {
  key: string; label: string; type: 'text' | 'textarea' | 'number' | 'select' | 'date' | 'toggle' | 'static';
  options?: { value: string; label: string }[]; unit?: string; hint?: string; text?: string; was?: string;
}
export interface ActionPreview { action: string; actionLabel: string; fields: ActionField[]; problems: string[]; notes: string[]; danger: boolean; confirmLabel: string }

interface ProposalBase {
  id: string;
  conversationId: string;
  status: 'pending' | 'applying' | 'applied' | 'cancelled';
  title: string;
  result: { links?: AiLink[] } | null;
  error: string | null;
  createdAt: string;
  appliedAt: string | null;
}
export type AiProposal = ProposalBase & (
  | { kind: 'menu_item'; payload: MenuItemPayload; preview: MenuItemPreview }
  | { kind: 'recipe_change'; payload: RecipeChangePayload; preview: RecipeChangePreview }
  | { kind: 'stock_item'; payload: StockItemPayload; preview: StockItemPreview }
  | { kind: 'invoice'; payload: InvoicePayload; preview: InvoicePreview }
  | { kind: 'action'; payload: ActionPayload; preview: ActionPreview }
);

export interface AiConversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: AiMessage[];
  proposals: AiProposal[];
}
export interface AiConversationRow { id: string; title: string; updatedAt: string }

export interface IngredientOption {
  id: string;
  name: string;
  unit: AiUnit;
  unitLabel: string;
  unitType: 'mass' | 'volume' | 'count';
  prepared: boolean;
  /** Полуфабрикат без складского учёта: в поставку его не принять. */
  virtual: boolean;
}

const BASE = '/edu-ai';
const statusKey = ['edu-ai', 'status'] as const;
const listKey = ['edu-ai', 'conversations'] as const;
const conversationKey = (id: string) => ['edu-ai', 'conversation', id] as const;

export function useAiStatus(enabled = true) {
  return useQuery({
    queryKey: statusKey,
    enabled,
    staleTime: 30_000,
    queryFn: async () => (await api.get<AiStatus>(`${BASE}/status`)).data,
  });
}

/** Подключить и отключить приложение, перейти на платное использование — действия владельца. */
export function useAiAppMutations() {
  const qc = useQueryClient();
  // Ответ сервера сразу попадает в кеш: раздел «EDU AI» открывается без ожидания повторного запроса.
  const refresh = (data?: Partial<AiStatus>) => {
    if (data && 'connected' in data) qc.setQueryData<AiStatus>(statusKey, (old) => (old ? { ...old, ...data } : old));
    void qc.invalidateQueries({ queryKey: statusKey });
    void qc.invalidateQueries({ queryKey: ['billing'] });
  };
  return {
    connect: useMutation({ mutationFn: async () => (await api.post<AiStatus>(`${BASE}/connect`)).data, onSuccess: (data) => refresh(data) }),
    disconnect: useMutation({ mutationFn: async () => (await api.post<AiStatus>(`${BASE}/disconnect`)).data, onSuccess: (data) => refresh(data) }),
    subscribe: useMutation({
      mutationFn: async (plan: AiPlan = 'basic') => (await api.post<{ invoice: { id: string; number: number; total: string } }>(`${BASE}/subscribe`, { plan })).data,
      onSuccess: () => refresh(),
    }),
  };
}

export function useAiConversations(enabled = true) {
  return useQuery({
    queryKey: listKey,
    enabled,
    queryFn: async () => (await api.get<AiConversationRow[]>(`${BASE}/conversations`)).data,
  });
}

export const isRunning = (conversation: AiConversation | undefined) => !!conversation?.messages.some((message) => message.status === 'running');

/** Диалог. Пока ответ готовится, сервер опрашивается: так в чате виден фактический статус обработки. */
export function useAiConversation(id: string | null) {
  return useQuery({
    queryKey: conversationKey(id ?? ''),
    enabled: !!id,
    queryFn: async () => (await api.get<AiConversation>(`${BASE}/conversations/${id}`)).data,
    refetchInterval: (query) => (isRunning(query.state.data) ? 1200 : false),
  });
}

export function useAiChatMutations() {
  const qc = useQueryClient();
  return {
    send: useMutation({
      mutationFn: async (input: { conversationId?: string; text: string; attachmentIds?: string[]; clientKey: string; mode?: AiMode }) =>
        (await api.post<{ conversationId: string }>(`${BASE}/messages`, input)).data,
      onSuccess: (data) => {
        void qc.invalidateQueries({ queryKey: conversationKey(data.conversationId) });
        void qc.invalidateQueries({ queryKey: listKey });
      },
    }),
    upload: useMutation({
      mutationFn: async (files: File[]) => {
        const form = new FormData();
        for (const file of files) form.append('files', file);
        return (await api.post<AiFile[]>(`${BASE}/attachments`, form)).data;
      },
    }),
    remove: useMutation({
      mutationFn: async (id: string) => (await api.delete(`${BASE}/conversations/${id}`)).data,
      onSuccess: () => { void qc.invalidateQueries({ queryKey: listKey }); },
    }),
  };
}

/** Речь в текст: запись нигде не сохраняется, обратно приходит текст для поля ввода. */
export async function transcribeVoice(recording: { audio: Blob; durationMs: number }, language: AiVoiceLanguage) {
  const form = new FormData();
  form.append('language', language);
  form.append('durationMs', String(recording.durationMs));
  form.append('audio', recording.audio, recording.audio.type.includes('mp4') ? 'voice.m4a' : recording.audio.type.includes('ogg') ? 'voice.ogg' : 'voice.webm');
  return (await api.post<{ text: string; language: 'ky' | 'ru' | 'en' | null }>(`${BASE}/voice`, form)).data;
}

export interface ConfirmResult { outcome: 'applied' | 'stale' | 'invalid'; message: string; proposal: AiProposal }

/** Правка, подтверждение и отмена превью. Результат сервера сразу кладётся в диалог. */
export function useAiProposalMutations(conversationId: string) {
  const qc = useQueryClient();
  const put = (proposal: AiProposal) => {
    qc.setQueryData<AiConversation>(conversationKey(conversationId), (current) => current && {
      ...current, proposals: current.proposals.map((item) => (item.id === proposal.id ? proposal : item)),
    });
  };
  return {
    update: useMutation({
      mutationFn: async ({ id, payload }: { id: string; payload: unknown }) => (await api.patch<AiProposal>(`${BASE}/proposals/${id}`, { payload })).data,
      onSuccess: put,
    }),
    confirm: useMutation({
      mutationFn: async (id: string) => (await api.post<ConfirmResult>(`${BASE}/proposals/${id}/confirm`)).data,
      onSuccess: (data) => {
        put(data.proposal);
        // Сохранённое изменение уже видно в штатных разделах.
        if (data.outcome === 'applied') void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'edu-ai' });
      },
    }),
    cancel: useMutation({
      mutationFn: async (id: string) => (await api.post<AiProposal>(`${BASE}/proposals/${id}/cancel`)).data,
      onSuccess: put,
    }),
    refresh: () => qc.invalidateQueries({ queryKey: conversationKey(conversationId) }),
  };
}

export function useAiIngredientOptions(enabled = true) {
  return useQuery({
    queryKey: ['edu-ai', 'options', 'ingredients'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => (await api.get<IngredientOption[]>(`${BASE}/options/ingredients`)).data,
  });
}

export const UNIT_LABEL: Record<AiUnit, string> = { g: 'г', kg: 'кг', ml: 'мл', l: 'л', pcs: 'шт' };
export const UNITS_BY_TYPE: Record<'mass' | 'volume' | 'count', AiUnit[]> = { mass: ['g', 'kg'], volume: ['ml', 'l'], count: ['pcs'] };
export const unitTypeOf = (unit: AiUnit) => (unit === 'g' || unit === 'kg' ? 'mass' : unit === 'ml' || unit === 'l' ? 'volume' : 'count');

/** «660.00» → «660», «1234.5» → «1 234,5». */
export function aiNumber(value: number | string | null | undefined, digits = 2) {
  if (value == null || value === '') return '—';
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

export function aiDate(iso: string | null | undefined) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
}
