import { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading, Toggle } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { ChoiceFilter } from '@/screens/admin/FilterDropdown';
import { WorkspaceSearch } from '@/screens/admin/WorkspaceSearch';
import { recordText, useRecordCards } from '@/screens/admin/RecordCards';
import { WarehouseRowIconButton, WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { WorkspaceHeaderCount } from '@/screens/admin/WorkspaceHeader';
import { colors, fontSize, spacing } from '@/theme';
import { transactionsForExport, useTrashedFinanceAccounts, useFinanceWrites,
  type AccountType, type FinanceAccount, type FinanceCategory, type FinanceData, type FinanceEntry } from './api';
import { AccountForm, ArchiveAccountForm, CategoryForm, RemoveCategoryForm, ReverseTransactionForm, TransactionDetail, TransactionForm,
  TransactionUnavailable } from './Forms';
import { FinanceEditorPage, FinanceQueryError, FinanceScroll, RegisterFilter, financeStyles } from './components';
import { FinanceRegister, type RegisterColumn } from './FinanceRegister';
import { TransactionCell } from './TransactionCell';
import { entryLabels, financeDateTime, financeMoney } from './format';
import { shareFinanceWorkbook } from './output';
import { categoryAccepts, categoryAncestors, categoryChoices, choice, isAutomaticFeeCategory } from './rules';
import { transactionDay, transactionReport, type TransactionFilters } from './transaction-report';
import { transactionWorkbook } from './report-workbooks';

const DEFAULT_COLUMNS = ['date', 'category', 'note', 'amount', 'account'];
export const emptyTransactionFilters = { scope: '', kind: '', categoryId: '', search: '' };
type SortKey = TransactionFilters['sortKey'];
export type TransactionScope = typeof emptyTransactionFilters & { sortKey?: SortKey; ascending?: boolean };

/** PWA `poster-search`: 200px on a wide screen, the whole row on a phone. */
function RegisterSearch({ value, onChange, last = false }: { value: string; onChange: (value: string) => void; last?: boolean }) {
  const phone = useRecordCards();
  return <WorkspaceSearch value={value} onChange={onChange} label="Быстрый поиск"
    style={phone ? styles.searchPhone : last ? styles.searchLast : undefined} />;
}

export function TransactionRegister({ data, period, range, periodActive, onResetPeriod, filters, onFilters, creating, onCreating, onOpenPurchase }: {
  data: FinanceData;
  period: ReactNode;
  range: { from: string; to: string };
  periodActive: boolean;
  onResetPeriod: () => void;
  /** Kept by the page: another period loads anew without losing the filters and the sorting. */
  filters: TransactionScope;
  onFilters: (next: Partial<TransactionScope>) => void;
  /** The form of a new transaction: also opened by «Добавить расход» of the statistics. */
  creating: boolean;
  onCreating: (open: boolean) => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const { scope, kind, categoryId, search, sortKey = 'date', ascending = false } = filters;
  const [openId, setOpenId] = useState('');
  const [reversing, setReversing] = useState<FinanceEntry>();
  const { editTransaction } = useFinanceWrites();
  const { canAction, canSection } = usePermissions();
  const canOpenPurchase = canSection('warehouse') && canAction('warehouseCosts');
  const reportFilters: TransactionFilters = { ...filters, sortKey, ascending };
  const { entries, categoriesById, accountNames, showDeleted, values, total } = transactionReport(data, reportFilters);
  const categoryOptions = categoryChoices(data.categories);
  const editCategoryChoices = (entryKind: 'income' | 'expense') => [
    ...(data.canManage ? [{ value: '', label: 'Без категории', translate: true }] : []),
    ...categoryOptions.filter(({ value }) => {
      const category = categoriesById.get(value);
      return !!category && categoryAccepts(category, entryKind);
    }),
  ];
  const incomeCategories = editCategoryChoices('income');
  const expenseCategories = editCategoryChoices('expense');
  const opened = data.entries.find(({ id }) => id === openId);
  // PWA `mayPost`: a limited view adds its own transactions unless the server says the view is read-only.
  const mayPost = !data.canViewAll && data.canPost !== false;
  const canCreate = data.accounts.length > 0 && (data.canManage || (mayPost && data.categories.length > 0));
  const sort = (key: SortKey) => ({
    ascending: key === sortKey ? ascending : undefined,
    toggle: () => onFilters({ sortKey: key, ascending: key !== sortKey || !ascending }),
  });

  async function exportXlsx(columns: RegisterColumn[]) {
    const fresh = await transactionsForExport(range.from, range.to);
    await shareFinanceWorkbook(transactionWorkbook(fresh, reportFilters, columns), 'Транзакции.xlsx');
  }

  return <>
    <WorkspaceHeaderCount count={entries.length} />
    <FinanceRegister title="Транзакции" columnPreference="finance-transactions" exportXlsx={exportXlsx} period={period} columns={[
      { key: 'date', label: 'Дата', width: 132, sort: sort('date') },
      { key: 'time', label: 'Время', width: 86 },
      { key: 'dealDate', label: 'Дата сделки', width: 132 },
      { key: 'category', label: 'Категория', width: 152 },
      { key: 'note', label: 'Комментарий', width: 220 },
      { key: 'amount', label: 'Сумма', width: 128, numeric: true, sort: sort('amount') },
      ...(data.canViewAll ? [{ key: 'balance', label: 'Баланс', width: 128, numeric: true }] : []),
      { key: 'account', label: 'Счёт', width: 156 },
      { key: 'type', label: 'Тип', width: 112 }, { key: 'actor', label: 'Сотрудник', width: 156 },
    ]} defaultColumns={DEFAULT_COLUMNS} filters={<>
      <ChoiceFilter label="Счёт" value={scope} onChange={(value) => onFilters({ scope: value })} options={data.accounts.map(choice)} />
      <ChoiceFilter label="Тип транзакции" value={kind} onChange={(value) => onFilters({ kind: value })}
        options={[...Object.entries(entryLabels).map(([value, label]) => ({ value, label })), { value: 'reversal', label: 'Удалённые' }]} />
      {categoryOptions.length || categoryId ? <ChoiceFilter label="Категория транзакции" value={categoryId}
        onChange={(value) => onFilters({ categoryId: value })} options={categoryOptions} /> : null}
      {scope || kind || categoryId || search || periodActive ? <FastPressable accessibilityRole="button" style={styles.reset}
        onPress={() => { onFilters(emptyTransactionFilters); onResetPeriod(); }}>
        <Text style={styles.link} translate>Сбросить всё</Text>
      </FastPressable> : null}
      <RegisterSearch last value={search} onChange={(value) => onFilters({ search: value })} />
    </>}
      tools={canCreate ? <Button title="Добавить транзакцию" size="md" style={styles.headerButton} onPress={() => onCreating(true)} /> : null}
      totals={showDeleted ? undefined : { date: { value: 'Итого', translate: true },
        amount: { value: total, display: financeMoney(total), tone: total < 0 ? 'danger' : undefined } }}
      rows={entries.map((entry) => {
        const cell = values(entry);
        const available = entry.kind === 'income' ? incomeCategories : expenseCategories;
        const currentCategory = entry.categoryId;
        const options = currentCategory && !available.some(({ value }) => value === currentCategory)
          ? [...available, { value: currentCategory, label: cell.category, translate: false }] : available;
        const when = financeDateTime(entry.occurredAt);
        const editable = entry.detailsEditable || entry.editable;
        const dealDate = cell.dealDate?.split('-').reverse().join('.') ?? null;
        const balance = entry.balanceAfter;
        return { id: entry.id, values: {
          date: { value: cell.date, display: transactionDay.format(new Date(entry.occurredAt)) },
          time: { value: cell.time }, dealDate: { value: dealDate },
          category: { value: cell.category, display: entry.editable ? <View style={styles.editCell}>
            <TransactionCell field="category" value={entry.categoryId ?? ''} display={cell.category} options={options}
              onSave={(value) => editTransaction.mutateAsync({ id: entry.id, categoryId: value || null })} />
          </View> : undefined },
          note: { value: cell.note, display: entry.editable ? <View style={styles.editCell}>
            <TransactionCell field="note" value={entry.note ?? ''} display={cell.note}
              onSave={(value) => editTransaction.mutateAsync({ id: entry.id, note: value })} />
          </View> : entry.reversedAt ? cell.note + ' · Удалена' : undefined },
          amount: { value: cell.amount, display: financeMoney(cell.amount), tone: cell.amount < 0 ? 'danger' : undefined },
          balance: { value: balance ?? null, display: financeMoney(balance), tone: (balance ?? 0) < 0 ? 'danger' : undefined },
          account: { value: cell.account }, type: { value: cell.type, translate: true }, actor: { value: cell.actor },
        }, action: <>
          <WarehouseRowIconButton icon={editable ? 'edit' : 'details'}
            label={(editable ? 'Редактировать транзакцию ' : 'Открыть транзакцию ') + when} onPress={() => setOpenId(entry.id)} />
          {entry.reversible ? <WarehouseRowMenu label={entry.note || when}
            actions={[{ label: 'Удалить', danger: true, onAction: () => setReversing(entry) }]} /> : null}
        </> };
      })} empty="За этот период нет транзакций по выбранным условиям" />
    {creating ? canCreate ? <TransactionForm data={data} initialAccountId={scope} initialCategoryId={categoryId} onClose={() => onCreating(false)} />
      : <TransactionUnavailable onClose={() => onCreating(false)} />
      : opened ? opened.detailsEditable ? <TransactionForm key={opened.id} entry={opened} data={data} onClose={() => setOpenId('')} />
        : <TransactionDetail key={opened.id} entry={opened} data={data} accountNames={accountNames} onClose={() => setOpenId('')}
          onOpenPurchase={canOpenPurchase ? onOpenPurchase : undefined} />
      : openId ? <TransactionUnavailable onClose={() => setOpenId('')} /> : null}
    {reversing ? <ReverseTransactionForm key={reversing.id} entry={reversing} onClose={() => setReversing(undefined)} /> : null}
  </>;
}

const accountTypes: Record<AccountType, string> = { cash: 'Наличные', noncash: 'Безналичный счёт' };
type AccountSort = 'name' | 'type' | 'balance';

export function AccountDirectory({ data, onOpenCashFlow }: { data: FinanceData; onOpenCashFlow?: (accountId: string) => void }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [sortKey, setSortKey] = useState<AccountSort>('name');
  const [ascending, setAscending] = useState(true);
  const [editor, setEditor] = useState<FinanceAccount | 'new' | 'trash' | null>(null);
  const [archive, setArchive] = useState<FinanceAccount>();
  if (editor === 'trash') return <AccountTrashPage onClose={() => setEditor(null)} />;
  if (editor) return <AccountForm account={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} />;

  const term = search.trim().toLocaleLowerCase('ru');
  const accounts = data.accounts.filter((account) => (!type || account.type === type) && account.name.toLocaleLowerCase('ru').includes(term))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name, 'ru');
      let order = byName;
      if (sortKey === 'type') order = accountTypes[a.type].localeCompare(accountTypes[b.type], 'ru');
      if (sortKey === 'balance') {
        if ((a.balance == null) !== (b.balance == null)) return a.balance == null ? 1 : -1;
        order = (a.balance ?? 0) - (b.balance ?? 0);
      }
      return (ascending ? order : -order) || byName;
    });
  const total = accounts.reduce((sum, account) => sum + (account.balance ?? 0), 0);
  const sort = (key: AccountSort) => ({
    ascending: key === sortKey ? ascending : undefined,
    toggle: () => {
      setSortKey(key);
      setAscending((previous) => key !== sortKey || !previous);
    },
  });
  return <FinanceScroll>
    <WorkspaceHeaderCount count={accounts.length} />
    <FinanceRegister title="Счета" columnPreference="finance-accounts" actionWidth={120} columns={[
      { key: 'name', label: 'Название', width: 300, sort: sort('name') },
      { key: 'type', label: 'Тип', width: 190, sort: sort('type') },
      { key: 'balance', label: 'Баланс', width: 170, numeric: true, sort: sort('balance') },
    ]} defaultColumns={['name', 'type', 'balance']} filters={<>
      <RegisterSearch value={search} onChange={setSearch} />
      <RegisterFilter active={!!type}>
        <Select title="Тип счёта" value={type} onChange={setType} style={styles.select} options={[
          { value: '', label: 'Все счета' }, { value: 'cash', label: 'Наличные' }, { value: 'noncash', label: 'Безналичные' },
        ]} />
      </RegisterFilter>
    </>} tools={data.canManage ? <>
      <FastPressable accessibilityRole="button" accessibilityLabel="Корзина" style={styles.textTool} onPress={() => setEditor('trash')}>
        <PwaIcon name="trash" size={18} color={colors.primary} />
        <Text style={styles.link} translate>Корзина</Text>
      </FastPressable>
      <Button title="Добавить счёт" size="md" style={styles.headerButton} onPress={() => setEditor('new')} />
    </> : null}
      totals={data.canViewAll ? { name: { value: 'Итого', translate: true }, balance: { value: total, display: financeMoney(total) } } : undefined}
      rows={accounts.map((account) => ({ id: account.id, values: {
        name: { value: account.name, display: <View style={styles.nameTags}>
          <Text style={recordText.title}>{account.name}</Text>
          {account.isDefault ? <Text style={styles.tag} translate>Для оплат</Text> : null}
          {account.isCollection ? <Text style={styles.tag} translate>Для инкассации</Text> : null}
        </View> },
        type: { value: accountTypes[account.type], translate: true },
        balance: { value: account.balance, display: financeMoney(account.balance),
          tone: !account.balance ? 'muted' : account.balance < 0 ? 'danger' : undefined },
      }, action: data.canViewAll ? <>
        {data.canManage ? <WarehouseRowIconButton icon="edit" label={'Редактировать ' + account.name} onPress={() => setEditor(account)} /> : null}
        {onOpenCashFlow ? <FastPressable accessibilityRole="link" accessibilityLabel={'Движение денег: ' + account.name}
          onPress={() => onOpenCashFlow(account.id)} style={styles.arrow}>
          <Text style={styles.arrowText}>→</Text>
        </FastPressable> : null}
        {data.canManage && !account.isDefault && !account.isCollection
          ? <WarehouseRowMenu label={account.name} actions={[{ label: 'Удалить', danger: true, onAction: () => setArchive(account) }]} /> : null}
      </> : null }))} empty="Счета не найдены" />
    {archive ? <ArchiveAccountForm account={archive} onClose={() => setArchive(undefined)} /> : null}
  </FinanceScroll>;
}

/** PWA AccountTrashPage: a page of its own with «Восстановить» in every row. */
function AccountTrashPage({ onClose }: { onClose: () => void }) {
  const trash = useTrashedFinanceAccounts();
  const { restoreAccount } = useFinanceWrites();
  return <FinanceEditorPage title="Корзина счетов" onClose={onClose}>
    {trash.data ? <FinanceRegister title="Удалённые счета" reportActions={false} actionWidth={130} columns={[
      { key: 'name', label: 'Название', width: 240 }, { key: 'type', label: 'Тип', width: 170 },
      { key: 'balance', label: 'Баланс', width: 150, numeric: true }, { key: 'removed', label: 'Дата удаления', width: 160 },
    ]} rows={trash.data.map((account) => ({ id: account.id, values: {
      name: { value: account.name }, type: { value: accountTypes[account.type], translate: true },
      balance: { value: account.balance, display: financeMoney(account.balance) },
      removed: { value: financeDateTime(account.archivedAt) },
    }, action: <FastPressable accessibilityRole="button" accessibilityLabel={'Восстановить ' + account.name} disabled={restoreAccount.isPending}
      style={[styles.reset, restoreAccount.isPending && styles.disabled]} onPress={() => restoreAccount.mutate(account.id)}>
      <Text style={styles.link} translate>Восстановить</Text>
    </FastPressable> }))} empty="Корзина счетов пуста" />
      : trash.isError ? <FinanceQueryError error={trash.error} retry={() => void trash.refetch()} /> : <Loading />}
    {restoreAccount.error ? <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(restoreAccount.error)}</Text> : null}
  </FinanceEditorPage>;
}

const categoryType = { income: 'Только доходы', expense: 'Только расходы', both: 'Доходы и расходы' };

export function CategoryDirectory({ data }: { data: FinanceData }) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [ascending, setAscending] = useState(true);
  const [editor, setEditor] = useState<FinanceCategory | 'new' | null>(null);
  const [remove, setRemove] = useState<FinanceCategory>();
  const [expanded, setExpanded] = useState<string[]>([]);
  const { setCategoryVisibility } = useFinanceWrites();
  if (editor) return <CategoryForm data={data} category={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} />;

  const categories = data.categories;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const descendants = new Map<string | null, FinanceCategory[]>();
  for (const category of [...categories].sort((a, b) => a.name.localeCompare(b.name, 'ru') * (ascending ? 1 : -1))) {
    const parent = category.parentId && byId.has(category.parentId) ? category.parentId : null;
    descendants.set(parent, [...(descendants.get(parent) ?? []), category]);
  }
  const term = search.trim().toLocaleLowerCase('ru');
  const matching = categories.filter((category) => (!kind || (kind === 'both' ? category.kind === 'both'
    : (kind === 'income' || kind === 'expense') && categoryAccepts(category, kind)))
    && category.name.toLocaleLowerCase('ru').includes(term));
  const visible = new Set(matching.flatMap((category) => [category.id, ...categoryAncestors(category, byId).map(({ id }) => id)]));
  const filtered = !!(term || kind);
  const people = new Map(data.employees.map(({ id, name }) => [id, name]));
  const positions = new Map(data.positions.map(({ id, name }) => [id, name]));
  function flatten(parent: string | null, depth: number): { category: FinanceCategory; depth: number; hasChildren: boolean; open: boolean }[] {
    return (descendants.get(parent) ?? []).filter(({ id }) => visible.has(id)).flatMap((category) => {
      const hasChildren = !!descendants.get(category.id)?.some(({ id }) => visible.has(id));
      const open = hasChildren && (filtered || expanded.includes(category.id));
      return [{ category, depth, hasChildren, open }, ...(open ? flatten(category.id, depth + 1) : [])];
    });
  }
  const visibility = (label: string, category: FinanceCategory, checked: boolean, editable: boolean, onChange: () => void) => ({
    value: checked ? 'Да' : 'Нет', translate: true,
    display: editable ? <Toggle checked={checked} disabled={setCategoryVisibility.isPending} accessibilityLabel={label + category.name}
      onChange={onChange} /> : undefined,
  });
  return <FinanceScroll>
    <WorkspaceHeaderCount count={matching.length} />
    {setCategoryVisibility.isError ? <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(setCategoryVisibility.error)}</Text> : null}
    <FinanceRegister title="Категории" reportActions={false} columns={[
      { key: 'name', label: 'Название', width: 260, sort: { ascending, toggle: () => setAscending((value) => !value) } },
      { key: 'type', label: 'Допустимые транзакции', width: 210 }, { key: 'pos', label: 'Показывать на кассе', width: 190 },
      { key: 'pnl', label: 'Отображать в P&L', width: 170 }, { key: 'access', label: 'Дополнительный доступ', width: 220 },
    ]} filters={<>
      <RegisterSearch value={search} onChange={setSearch} />
      <RegisterFilter active={!!kind}>
        <Select title="Тип категории" value={kind} onChange={setKind} style={styles.select} options={[
          { value: '', label: 'Все категории' }, { value: 'income', label: 'Доходы' }, { value: 'expense', label: 'Расходы' },
          { value: 'both', label: 'Доходы и расходы' },
        ]} />
      </RegisterFilter>
    </>} tools={data.canManage ? <Button title="Добавить категорию" size="md" style={styles.headerButton} onPress={() => setEditor('new')} /> : null}
      rows={flatten(null, 0).map(({ category, depth, hasChildren, open }) => {
      const automaticFee = isAutomaticFeeCategory(category);
      const access = [...category.positionIds.map((id) => positions.get(id)), ...category.userIds.map((id) => people.get(id))]
        .filter(Boolean).join(', ') || '—';
      return { id: category.id, values: {
        name: { value: category.name, display: <View style={[styles.category, { paddingLeft: Math.min(depth, 6) * 20 }]}>
          {hasChildren && !filtered ? <FastPressable accessibilityRole="button" accessibilityLabel={(open ? 'Свернуть ' : 'Раскрыть ') + category.name}
            accessibilityState={{ expanded: open }} hitSlop={8} style={styles.expander}
            onPress={() => setExpanded((current) => open ? current.filter((id) => id !== category.id) : [...current, category.id])}>
            <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
          </FastPressable> : <View style={styles.expander}>
            {hasChildren ? <PwaIcon name="chevronDown" size={16} color={colors.textMuted} /> : null}
          </View>}
          <Text style={recordText.title}>{category.name}</Text>
        </View> },
        type: { value: categoryType[category.kind], translate: true },
        pos: visibility('Показывать на кассе: ', category, !!category.showOnPos, data.canManage,
          () => setCategoryVisibility.mutate({ id: category.id, showOnPos: !category.showOnPos })),
        pnl: visibility('Отображать в P&L — ', category, category.showInProfitLoss !== false, data.canManage && !automaticFee,
          () => setCategoryVisibility.mutate({ id: category.id, showInProfitLoss: category.showInProfitLoss === false })),
        access: { value: access, tone: 'muted' as const },
      }, action: data.canManage ? <>
        <WarehouseRowIconButton icon="edit" label={'Редактировать ' + category.name} onPress={() => setEditor(category)} />
        {!automaticFee ? <WarehouseRowMenu label={category.name}
          actions={[{ label: 'Удалить', danger: true, onAction: () => setRemove(category) }]} /> : null}
      </> : null };
    })} empty="Категории транзакций не найдены" />
    {remove ? <RemoveCategoryForm key={remove.id} category={remove} categories={data.categories} onClose={() => setRemove(undefined)} /> : null}
  </FinanceScroll>;
}

const styles = StyleSheet.create({
  searchPhone: { width: '100%' },
  searchLast: { marginLeft: 'auto' },
  select: { height: 36, minWidth: 184, borderRadius: 8 },
  reset: { minHeight: 36, justifyContent: 'center' },
  link: { color: colors.primary, fontSize: 14 },
  disabled: { opacity: 0.5 },
  headerButton: { height: 36, paddingHorizontal: spacing.md },
  textTool: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.xs },
  editCell: { alignSelf: 'stretch' },
  nameTags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  tag: { color: colors.textMuted, fontSize: fontSize.xs },
  arrow: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  arrowText: { color: colors.primary, fontSize: 16 },
  category: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  expander: { width: 24, alignItems: 'center', justifyContent: 'center' },
});
