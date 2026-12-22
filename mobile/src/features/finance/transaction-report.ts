import type { FinanceAccount, FinanceCategory, FinanceEntry } from './api';
import { entryCategoryLabel, entryLabel, financeDateTime, financeLocalTime, financeMoney } from './format';
import { categoryAncestors } from './rules';

export const transactionDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek' });
export type TransactionReportData = { entries: FinanceEntry[]; accounts: FinanceAccount[]; categories: FinanceCategory[] };
export type TransactionFilters = {
  scope: string; kind: string; categoryId: string; search: string; sortKey: 'amount' | 'date'; ascending: boolean;
};

/** Port of PWA transaction-report.ts: the filtered and sorted journal and the text of its cells. */
export function transactionReport(data: TransactionReportData, { scope, kind, categoryId, search, sortKey, ascending }: TransactionFilters) {
  const accountNames = new Map(data.accounts.map(({ id, name }) => [id, name]));
  const categoriesById = new Map(data.categories.map((category) => [category.id, category]));
  const selectedCategories = new Set(categoryId ? data.categories.filter((category) => category.id === categoryId
    || categoryAncestors(category, categoriesById).some(({ id }) => id === categoryId)).map(({ id }) => id) : []);
  const categoryName = (entry: FinanceEntry) => entry.kind === 'transfer' && !entry.reversalOf ? 'Переводы'
    : entryCategoryLabel(entry, entry.categoryId ? categoriesById.get(entry.categoryId)?.name : undefined);
  const amount = (entry: FinanceEntry) => !scope && entry.kind === 'transfer' ? Math.abs(entry.amount) : entry.amount;
  const showDeleted = kind === 'reversal';
  const term = search.trim().toLocaleLowerCase('ru');
  const entries = data.entries.filter((entry) => (!scope || entry.accountId === scope)
    && (scope || entry.kind !== 'transfer' || !entry.counterpartyAccountId || entry.counterpartyArchived || entry.amount < 0)
    && (showDeleted ? !!(entry.reversalOf || entry.reversedAt) : !entry.reversalOf && !entry.reversedAt && (!kind || entry.kind === kind))
    && (!categoryId || (!!entry.categoryId && selectedCategories.has(entry.categoryId)))
    && [entry.note, entry.actorName, accountNames.get(entry.accountId),
      entry.counterpartyAccountId && (accountNames.get(entry.counterpartyAccountId) ?? entry.counterpartyName),
      categoryName(entry), entryLabel(entry), financeDateTime(entry.occurredAt), transactionDay.format(new Date(entry.occurredAt)),
      financeMoney(amount(entry))].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(term))
    .sort((a, b) => {
      const byAmount = sortKey === 'amount' ? amount(a) - amount(b) : 0;
      const order = byAmount || a.occurredAt.localeCompare(b.occurredAt)
        || (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id);
      return ascending ? order : -order;
    });
  function values(entry: FinanceEntry) {
    const name = accountNames.get(entry.accountId) ?? '—';
    const counterparty = entry.counterpartyAccountId
      ? accountNames.get(entry.counterpartyAccountId) ?? entry.counterpartyName ?? '—' : null;
    return {
      date: financeDateTime(entry.occurredAt), time: financeLocalTime(new Date(entry.occurredAt)).slice(11),
      dealDate: entry.dealDate?.slice(0, 10) || null,
      category: categoryName(entry), note: entry.note || '—', amount: amount(entry), balance: entry.balanceAfter ?? null,
      account: counterparty ? (entry.amount < 0 ? [name, counterparty] : [counterparty, name]).join(' → ') : name,
      type: entryLabel(entry), actor: entry.actorName || '—',
    };
  }
  const total = entries.reduce((sum, entry) => sum + (!scope && entry.kind === 'transfer' ? 0 : Math.round(entry.amount * 100)), 0) / 100;
  return { entries, categoriesById, accountNames, showDeleted, values, total };
}
