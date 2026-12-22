import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';

/** Bonuses are saved up and pay for a part of later checks; a discount lowers the check itself. */
export type Program = 'bonus' | 'discount';
export const programLabels: Record<Program, string> = { bonus: 'Бонусная система', discount: 'Скидочная система' };

export interface ClientGroup {
  id: string;
  name: string;
  program: Program;
  percent: number;
  /** New guests come here. */
  isDefault: boolean;
  /** «Переход между группами»: the sum of purchases that brings a guest here; null — only by hand. */
  threshold: number | null;
  clients: number;
}

export interface Client {
  id: string;
  name: string;
  cardNumber: string | null;
  phone: string | null;
  birthday: string | null;
  comment: string | null;
  groupId: string;
  /** Came from the ordo + app: the name and the card are the guest's own. */
  fromApp: boolean;
  /** The guest keeps the cafe in the app. */
  joined: boolean;
  balance: number;
  totalPaid: number;
  checks: number;
  lastVisitAt: string | null;
  createdAt: string;
  archived: boolean;
}
export type ClientInput = Pick<Client, 'name' | 'cardNumber' | 'phone' | 'birthday' | 'comment' | 'groupId'>;

export interface Programs {
  maxBonusPercent: number;
  welcomeBonus: number;
  bonusLevels: boolean;
  discountLevels: boolean;
  groups: ClientGroup[];
}
export type ProgramsInput = Omit<Programs, 'groups'> & { levels: { groupId: string; threshold: number }[] };

export interface Exclusions {
  categories: { id: string; name: string; parentId: string | null }[];
  dishes: { id: string; name: string; categoryId: string; price: number; excludeFromDiscounts: boolean }[];
  categoryIds: string[];
  dishIds: string[];
}

export interface ReportFigures {
  revenue: number;
  /** Null without the right to see costs. */
  profit: number | null;
  checks: number;
  avgCheck: number;
  spent: number;
  earned: number;
}
export type PayMethod = 'cash' | 'card' | 'qr' | 'other' | 'bonuses';
export type EntryKind = 'welcome' | 'earn' | 'spend' | 'refund_earn' | 'refund_spend' | 'manual';

export interface ClientReport {
  client: Pick<Client, 'id' | 'name' | 'cardNumber' | 'phone' | 'fromApp' | 'balance' | 'totalPaid' | 'checks' | 'lastVisitAt' | 'createdAt'>
    & { group: { name: string; program: Program; percent: number } };
  range: { from: string; to: string };
  today: ReportFigures;
  total: ReportFigures;
  days: (ReportFigures & { day: string })[];
  methods: Record<PayMethod, { amount: number; checks: number }>;
  dishes: { name: string; quantity: number; revenue: number }[];
  recentChecks: { id: string; orderNumber: number; closedAt: string; total: number; refunded: boolean; discount: number; spent: number; earned: number }[];
  entries: { id: string; kind: EntryKind; amount: number; balance: number; comment: string | null; actorName: string | null; createdAt: string;
    orderNumber: number | null }[];
}

const BASE = '/admin/loyalty';
export const loyaltyKey = ['admin', 'loyalty'] as const;

export const useClientGroups = () => useQuery({ queryKey: [...loyaltyKey, 'groups'],
  queryFn: async () => (await api.get<ClientGroup[]>(BASE + '/groups')).data });
export const useClients = () => useQuery({ queryKey: [...loyaltyKey, 'clients'],
  queryFn: async () => (await api.get<{ groups: ClientGroup[]; clients: Client[] }>(BASE + '/clients')).data });
export const usePrograms = () => useQuery({ queryKey: [...loyaltyKey, 'programs'],
  queryFn: async () => (await api.get<Programs>(BASE + '/programs')).data });
export const useExclusions = () => useQuery({ queryKey: [...loyaltyKey, 'exclusions'],
  queryFn: async () => (await api.get<Exclusions>(BASE + '/exclusions')).data });
export const useClientReport = (id: string, range: { from?: string; to?: string }) => useQuery({
  queryKey: [...loyaltyKey, 'report', id, range.from, range.to],
  queryFn: async () => (await api.get<ClientReport>(`${BASE}/clients/${id}/report`, { params: range })).data,
});

/** Every change of the loyalty pages: saves, refreshes them all and says what happened. */
function useChange<Input, Result>(run: (input: Input) => Promise<Result>, message: (result: Result, input: Input) => string) {
  const client = useQueryClient();
  const push = useNotifications((state) => state.push);
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, input) => {
      await client.invalidateQueries({ queryKey: loyaltyKey });
      push({ type: 'success', at: new Date().toISOString(), message: message(result, input) });
    },
  });
}

export const useSaveGroup = () => useChange(
  async ({ id, ...body }: Pick<ClientGroup, 'name' | 'program' | 'percent' | 'isDefault'> & { id?: string }) => {
    // Another group becomes the one for newcomers instead of switching this one off.
    const input = { ...body, isDefault: body.isDefault || undefined };
    return id ? api.put(`${BASE}/groups/${id}`, input) : api.post(BASE + '/groups', input);
  }, () => 'Группа сохранена');
export const useRemoveGroup = () => useChange((id: string) => api.delete(`${BASE}/groups/${id}`), () => 'Группа удалена');
export const useSavePrograms = () => useChange((body: ProgramsInput) => api.put(BASE + '/programs', body), () => 'Программы лояльности сохранены');
export const useSaveExclusions = () => useChange(
  (body: Pick<Exclusions, 'categoryIds' | 'dishIds'>) => api.put(BASE + '/exclusions', body), () => 'Исключения сохранены');
export const useSaveClient = () => useChange(async ({ id, input }: { id?: string; input: ClientInput }) =>
  (id ? await api.put<Client>(`${BASE}/clients/${id}`, input) : await api.post<Client>(BASE + '/clients', input)).data,
  (_, { id }) => id ? 'Клиент сохранён' : 'Клиент добавлен');
export const useArchiveClient = () => useChange(({ id, archived }: { id: string; archived: boolean }) =>
  api.patch(`${BASE}/clients/${id}/archive`, { archived }), (_, { archived }) => archived ? 'Клиент перемещён в корзину' : 'Клиент восстановлен');
export const useChangeBonuses = () => useChange(({ id, amount, comment }: { id: string; amount: number; comment: string }) =>
  api.post(`${BASE}/clients/${id}/bonuses`, { amount, comment }), (_, { amount }) => amount > 0 ? 'Бонусы начислены' : 'Бонусы списаны');

export type ImportRow = { name: string; cardNumber?: string; phone?: string; group?: string; balance?: number };
export const useImportClients = () => useChange(async (rows: ImportRow[]) =>
  (await api.post<{ added: number; skipped: number }>(BASE + '/clients/import', { rows })).data,
  ({ added, skipped }) => `Добавлено клиентов: ${added}` + (skipped ? `, уже были: ${skipped}` : ''));

export const failure = (...errors: unknown[]) => {
  const error = errors.find(Boolean);
  return error ? apiError(error) : '';
};
export const percentText = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
/** 12345678 → 1234 5678, as on the guest's phone. */
export const cardText = (card: string | null) => card?.length === 8 ? card.slice(0, 4) + ' ' + card.slice(4) : card ?? '';
