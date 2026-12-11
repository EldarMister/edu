import { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { printAsync } from 'expo-print';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Button, EmptyState, Field, Loading, Toggle } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { RecordCard, RecordMetric, RecordSort, useRecordCards } from '@/screens/admin/RecordCards';
import { shareCsv } from '@/screens/admin/print';
import { WarehouseMultiSelect } from '@/screens/admin/WarehouseMultiSelect';
import { WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { useTrashedFinanceAccounts, useFinanceWrites, type FinanceAccount, type FinanceCategory, type FinanceData, type FinanceEntry } from './api';
import { AccountForm, ArchiveAccountForm, CategoryForm, RemoveCategoryForm, ReverseTransactionForm,
  TransactionCommentForm, TransactionForm } from './Forms';
import { FinanceLine, FinanceQueryError, RegisterFilter, financeStyles, useFinanceTransactionPanelProps } from './components';
import { TransactionCell } from './TransactionCell';
import { entryCategoryLabel, entryLabel, entryLabels, financeDateTime, financeDay, financeLocalTime, financeMoney } from './format';
import { categoryAccepts, categoryAncestors, categoryChoices, choice, isAutomaticFeeCategory } from './rules';

const COLUMN_SPECS = [
  { key: 'date', label: 'Дата', width: 132 },
  { key: 'time', label: 'Время', width: 86 },
  { key: 'category', label: 'Категория', width: 152 },
  { key: 'note', label: 'Комментарий', width: 220 },
  { key: 'amount', label: 'Сумма', width: 128 },
  { key: 'balance', label: 'Баланс', width: 128 },
  { key: 'account', label: 'Счёт', width: 156 },
  { key: 'kind', label: 'Тип', width: 112 },
  { key: 'employee', label: 'Сотрудник', width: 156 },
] as const;
type Column = typeof COLUMN_SPECS[number]['key'];
const DEFAULT_COLUMNS: Column[] = ['date', 'category', 'note', 'amount', 'account'];
const transactionDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek' });
const shortDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');
const escapeHtml = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
const nameSort = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'ru');

function RowIcon({ icon, label, onPress, danger }: { icon: PwaIconName; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={styles.rowIcon}>
      <PwaIcon name={icon} size={17} color={danger ? colors.danger : colors.textMuted} />
    </FastPressable>
  );
}

export function TransactionRegister({ data, allowExport, filtered = false, onResetPeriod, onOpenPurchase }: {
  data: FinanceData;
  allowExport: boolean;
  /** The period filter is narrower than «За всё время». */
  filtered?: boolean;
  onResetPeriod?: () => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [kind, setKind] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<'create' | 'edit' | 'reverse' | null>(null);
  const [columns, saveColumns] = useColumnPreference<Column>('finance-transactions', DEFAULT_COLUMNS);
  const [exporting, setExporting] = useState<'csv' | 'print' | null>(null);
  const push = useNotifications((state) => state.push);
  const { editTransaction } = useFinanceWrites();
  const { canAction, canSection } = usePermissions();
  const transactionPanelProps = useFinanceTransactionPanelProps();
  const canOpenPurchase = canSection('warehouse') && canAction('warehouseCosts');

  function changeColumns(next: Column[]) {
    if (!next.length) return;
    saveColumns(next);
  }

  const accounts = new Map(data.accounts.map((account) => [account.id, account.name]));
  const categoriesById = new Map(data.categories.map((category) => [category.id, category]));
  const categoryOptions = categoryChoices(data.categories);
  const editCategoryChoices = (kind: 'income' | 'expense') => [
    ...(data.canManage ? [{ value: '', label: 'Без категории', translate: true }] : []),
    ...categoryOptions.filter(({ value }) => {
      const category = categoriesById.get(value);
      return !!category && categoryAccepts(category, kind);
    }),
  ];
  const incomeCategories = editCategoryChoices('income');
  const expenseCategories = editCategoryChoices('expense');
  const permittedColumns = COLUMN_SPECS.filter(({ key }) => key !== 'balance' || data.canViewAll);
  const selectedColumns = permittedColumns.filter(({ key }) => columns.includes(key));
  const visibleColumns = selectedColumns.length ? selectedColumns : permittedColumns.filter(({ key }) => DEFAULT_COLUMNS.includes(key));
  const term = search.trim().toLocaleLowerCase('ru-RU');
  const showDeleted = kind === 'reversal';
  const selectedCategories = new Set(categoryId ? data.categories.filter((category) => category.id === categoryId
    || categoryAncestors(category, categoriesById).some(({ id }) => id === categoryId)).map(({ id }) => id) : []);
  const categoryName = (entry: FinanceEntry) => entry.kind === 'transfer' && !entry.reversalOf ? 'Переводы'
    : entryCategoryLabel(entry, entry.categoryId ? categoriesById.get(entry.categoryId)?.name : undefined);
  const counterpartyName = (entry: FinanceEntry) => entry.counterpartyAccountId
    ? accounts.get(entry.counterpartyAccountId) ?? entry.counterpartyName ?? '—' : null;
  const shownAmount = (entry: FinanceEntry) => !accountId && entry.kind === 'transfer' ? Math.abs(entry.amount) : entry.amount;
  const rows = data.entries.filter((entry) => {
    const deduplicated = accountId || entry.kind !== 'transfer' || !entry.counterpartyAccountId || entry.counterpartyArchived || entry.amount < 0;
    const deleted = !!(entry.reversalOf || entry.reversedAt);
    return deduplicated && (!accountId || entry.accountId === accountId)
      && (showDeleted ? deleted : !deleted && (!kind || entry.kind === kind))
      && (!categoryId || (!!entry.categoryId && selectedCategories.has(entry.categoryId)))
      && (!term || [entry.note, entry.actorName, accounts.get(entry.accountId), counterpartyName(entry), categoryName(entry),
        entryLabel(entry), financeDateTime(entry.occurredAt), transactionDay.format(new Date(entry.occurredAt)),
        financeMoney(shownAmount(entry))].filter(Boolean).join(' ').toLocaleLowerCase('ru-RU').includes(term));
  }).sort((left, right) => (sortAsc ? 1 : -1) * (left.occurredAt.localeCompare(right.occurredAt)
    || (left.createdAt ?? '').localeCompare(right.createdAt ?? '') || left.id.localeCompare(right.id)));
  const entry = data.entries.find(({ id }) => selected === id);
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  // PWA `mayPost`: a limited view adds its own transactions unless the server says the view is read-only.
  const mayPost = !data.canViewAll && data.canPost !== false;
  const canCreate = data.accounts.length > 0 && (data.canManage || (mayPost && data.categories.length > 0));
  const total = rows.reduce((sum, row) => sum + (!accountId && row.kind === 'transfer' ? 0 : Math.round(row.amount * 100)), 0) / 100;
  const anyFilter = !!(accountId || kind || categoryId || search || filtered);

  function cells(row: FinanceEntry): Record<Column, string> {
    const account = accounts.get(row.accountId) ?? '—';
    const counterparty = counterpartyName(row);
    return {
      date: financeDateTime(row.occurredAt),
      time: financeLocalTime(new Date(row.occurredAt)).slice(11),
      category: categoryName(row),
      note: row.note || '—',
      amount: financeMoney(shownAmount(row)),
      account: counterparty ? (row.amount < 0 ? [account, counterparty] : [counterparty, account]).join(' → ') : account,
      balance: financeMoney(row.balanceAfter),
      kind: entryLabel(row),
      employee: row.actorName || '—',
    };
  }

  async function output(action: 'csv' | 'print') {
    setExporting(action);
    try {
      const header = visibleColumns.map(({ label }) => label);
      const body = rows.map((row) => {
        const values = cells(row);
        return visibleColumns.map(({ key }) => values[key]);
      });
      if (action === 'csv') {
        const safe = rows.map((row) => {
          const values = cells(row);
          return visibleColumns.map(({ key }) => {
            if (key === 'amount') return shownAmount(row);
            if (key === 'balance') return row.balanceAfter ?? '';
            return /^\s*[=+@\-]/.test(values[key]) ? "'" + values[key] : values[key];
          });
        });
        await shareCsv('Транзакции', [header, ...safe]);
      } else {
        const table = '<table border="1" cellspacing="0" cellpadding="6"><thead><tr>'
          + header.map((cell) => '<th>' + escapeHtml(cell) + '</th>').join('') + '</tr></thead><tbody>'
          + body.map((row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('')
          + '</tbody></table>';
        await printAsync({ html: '<meta charset="utf-8"><h1>Транзакции</h1>' + table });
      }
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setExporting(null);
    }
  }

  function open(id: string, action: 'edit' | 'reverse' | null = null) {
    setSelected(id);
    setEditing(action);
  }

  return (
    <View style={financeStyles.stack}>
      <View style={financeStyles.toolbar}>
        <Select title="Счёт" value={accountId} onChange={setAccountId} options={[{ value: '', label: 'Счёт' }, ...data.accounts.map(choice)]} />
        <Select title="Тип транзакции" value={kind} onChange={setKind} options={[{ value: '', label: 'Все операции' },
          ...Object.entries(entryLabels).map(([value, label]) => ({ value, label })), { value: 'reversal', label: 'Удалённые' }]} />
        {categoryOptions.length || categoryId ? <Select title="Категория транзакции" value={categoryId} onChange={setCategoryId} searchable
          options={[{ value: '', label: 'Категория' }, ...categoryOptions]} /> : null}
        {anyFilter ? <Button title="Сбросить всё" variant="secondary" size="md"
          onPress={() => { setAccountId(''); setCategoryId(''); setKind(''); setSearch(''); onResetPeriod?.(); }} /> : null}
      </View>
      <Field accessibilityLabel="Быстрый поиск" placeholder="Быстрый поиск" value={search} onChangeText={setSearch} containerStyle={styles.search} />
      <View style={financeStyles.toolbar}>
        <WarehouseMultiSelect label="Столбцы" value={visibleColumns.map(({ key }) => key)} onChange={changeColumns}
          options={permittedColumns.map(({ key, label }) => ({ value: key, label }))} />
        {allowExport ? <Button icon="export" title="Экспорт" size="md" variant="secondary" disabled={!rows.length || !!exporting} loading={exporting === 'csv'} onPress={() => void output('csv')} /> : null}
        {allowExport ? <Button icon="adminPrinter" title="Печать" size="md" variant="secondary" disabled={!rows.length || !!exporting} loading={exporting === 'print'} onPress={() => void output('print')} /> : null}
        {canCreate ? <Button title="Добавить транзакцию" size="md" onPress={() => { setSelected(''); setEditing('create'); }} /> : null}
      </View>
      {rows.length && cards ? <View style={[financeStyles.card, styles.tableCard]}>
        <RecordSort columns={[{ key: 'date', label: 'Дата' }]} active="date" descending={!sortAsc} onSort={() => setSortAsc((value) => !value)} />
        {rows.map((row) => {
          const values = cells(row);
          const amount = shownAmount(row);
          const available = row.kind === 'income' ? incomeCategories : expenseCategories;
          const currentCategory = row.categoryId;
          const editOptions = currentCategory && !available.some(({ value }) => value === currentCategory)
            ? [...available, { value: currentCategory, label: values.category, translate: false }] : available;
          const shown = visibleColumns.filter(({ key }) => key !== 'date' && key !== 'time' && key !== 'amount');
          return <RecordCard key={row.id} onPress={() => open(row.id)}
            title={<View style={styles.cardTitle}>
              <Text style={styles.cardDate}>{values.date}</Text>
              {visibleColumns.some(({ key }) => key === 'amount')
                ? <Text style={[styles.cardDate, amount < 0 && styles.negative]}>{values.amount}</Text> : null}
            </View>}
            trailing={<>
              {row.detailsEditable || row.editable
                ? <RowIcon icon="pencil" label={'Редактировать транзакцию ' + financeDateTime(row.occurredAt)} onPress={() => open(row.id, 'edit')} />
                : null}
              {row.reversible ? <WarehouseRowMenu label={row.note || financeDateTime(row.occurredAt)}
                actions={[{ label: 'Удалить', danger: true, onAction: () => open(row.id, 'reverse') }]} /> : null}
            </>}>
            {shown.map(({ key, label }) => <RecordMetric key={key} label={label} wide={key === 'note'}>
              {row.editable && (key === 'category' || key === 'note')
                ? <TransactionCell field={key} value={key === 'category' ? row.categoryId ?? '' : row.note ?? ''}
                  display={values[key]} options={key === 'category' ? editOptions : undefined}
                  onSave={(value) => editTransaction.mutateAsync(key === 'category'
                    ? { id: row.id, categoryId: value || null } : { id: row.id, note: value })} />
                : <Text style={[key === 'note' && row.reversedAt ? styles.muted : styles.value,
                  key === 'balance' && (row.balanceAfter ?? 0) < 0 && styles.negative]}>
                  {key === 'note' && row.reversedAt ? values.note + ' · Удалена' : values[key]}
                </Text>}
            </RecordMetric>)}
          </RecordCard>;
        })}
        {!showDeleted ? <View style={styles.totals}><FinanceLine label="Итого" value={financeMoney(total)} /></View> : null}
      </View> : rows.length ? (
        <View style={[financeStyles.card, styles.tableCard]}>
          <SheetScrollView horizontal>
            <View>
              <View style={[styles.tableRow, styles.tableHead]}>
                {visibleColumns.map(({ key, label, width }) => key === 'date' ? (
                  <FastPressable key={key} accessibilityRole="button" onPress={() => setSortAsc((value) => !value)} style={[styles.cell, { width }]}>
                    <Text style={styles.headText} translate>{label}{sortAsc ? ' ↑' : ' ↓'}</Text>
                  </FastPressable>
                ) : <Text key={key} style={[styles.cell, styles.headText, { width }, (key === 'amount' || key === 'balance') && styles.numeric]} translate>{label}</Text>)}
                <View style={styles.actionsCell} />
              </View>
              {rows.map((row, index) => {
                const values = cells(row);
                const amount = shownAmount(row);
                const available = row.kind === 'income' ? incomeCategories : expenseCategories;
                const currentCategory = row.categoryId;
                const editOptions = currentCategory && !available.some(({ value }) => value === currentCategory)
                  ? [...available, { value: currentCategory, label: values.category, translate: false }] : available;
                const showDate = !index || financeDay(new Date(row.occurredAt)) !== financeDay(new Date(rows[index - 1].occurredAt));
                return (
                  <View key={row.id} style={styles.tableRow}>
                    {visibleColumns.map(({ key, width }) => {
                      if (row.editable && (key === 'category' || key === 'note')) {
                        return <View key={key} style={[styles.cell, { width }]}>
                          <TransactionCell field={key} value={key === 'category' ? row.categoryId ?? '' : row.note ?? ''}
                            display={values[key]} options={key === 'category' ? editOptions : undefined}
                            onSave={(value) => editTransaction.mutateAsync(key === 'category'
                              ? { id: row.id, categoryId: value || null } : { id: row.id, note: value })} />
                        </View>;
                      }
                      return <FastPressable key={key} onPress={() => open(row.id)} style={[styles.cell, { width }]}
                        accessibilityLabel={key === 'balance' && row.balanceAfter != null
                          ? `Баланс счёта «${accounts.get(row.accountId) ?? '—'}» после транзакции: ${values.balance}` : undefined}>
                        <Text numberOfLines={2} style={[
                          key === 'amount' ? [styles.numeric, styles.value, amount < 0 && styles.negative]
                            : key === 'balance' ? [styles.numeric, styles.value, (row.balanceAfter ?? 0) < 0 && styles.negative]
                            : key === 'note' && row.reversedAt ? styles.muted : styles.value]}>
                          {key === 'date' ? showDate ? transactionDay.format(new Date(row.occurredAt)) : ''
                            : key === 'note' && row.reversedAt ? values.note + ' · Удалена' : values[key]}
                        </Text>
                      </FastPressable>;
                    })}
                    <View style={[styles.actionsCell, styles.actions]}>
                      {row.detailsEditable || row.editable
                        ? <RowIcon icon="pencil" label={'Редактировать транзакцию ' + financeDateTime(row.occurredAt)} onPress={() => open(row.id, 'edit')} />
                        : <FastPressable accessibilityRole="button" accessibilityLabel={'Открыть транзакцию ' + financeDateTime(row.occurredAt)}
                          onPress={() => open(row.id)} style={styles.rowIcon}>
                          <Text style={styles.link} translate>Открыть</Text>
                        </FastPressable>}
                      {row.reversible ? <WarehouseRowMenu label={row.note || financeDateTime(row.occurredAt)}
                        actions={[{ label: 'Удалить', danger: true, onAction: () => open(row.id, 'reverse') }]} /> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </SheetScrollView>
          {!showDeleted ? <View style={styles.totals}><FinanceLine label="Итого" value={financeMoney(total)} /></View> : null}
        </View>
      ) : <EmptyState text="За этот период нет транзакций по выбранным условиям" />}
      <BottomSheet {...transactionPanelProps} visible={!!entry && editing === null} title={entry?.editable ? 'Редактирование транзакции' : 'Транзакция'} maxHeight="90%"
        onClose={() => setSelected('')}>
        {entry ? <TransactionDetail entry={entry} accounts={accounts} categoryName={entry.categoryId ? categoriesById.get(entry.categoryId)?.name : undefined}
          onEdit={() => setEditing('edit')} onReverse={() => setEditing('reverse')}
          onOpenPurchase={canOpenPurchase && onOpenPurchase ? onOpenPurchase : undefined} /> : null}
      </BottomSheet>
      <BottomSheet visible={!!selected && !entry} title="Транзакция недоступна" onClose={() => { setSelected(''); setEditing(null); }}>
        <Text accessibilityRole="alert" style={financeStyles.muted} translate>Проверьте период или права доступа к транзакции.</Text>
      </BottomSheet>
      {entry && editing === 'edit' && entry.detailsEditable ? <TransactionForm key={entry.id} entry={entry} data={data}
        onClose={() => setEditing(null)} onComplete={() => { setEditing(null); setSelected(''); }} /> : null}
      {entry && editing === 'edit' && !entry.detailsEditable && entry.editable ? (
        <TransactionCommentForm entry={entry} categories={data.categories} owner={data.canManage}
          onClose={() => setEditing(null)} onComplete={() => { setEditing(null); setSelected(''); }} />
      ) : null}
      {entry && editing === 'reverse' ? <ReverseTransactionForm entry={entry} onClose={() => setEditing(null)}
        onComplete={() => { setEditing(null); setSelected(''); }} /> : null}
      {editing === 'create' ? <TransactionForm data={data} initialAccountId={accountId} initialCategoryId={categoryId}
        onClose={() => setEditing(null)} /> : null}
    </View>
  );
}

function TransactionDetail({ entry, accounts, categoryName, onEdit, onReverse, onOpenPurchase }: {
  entry: FinanceEntry;
  accounts: Map<string, string>;
  categoryName?: string;
  onEdit: () => void;
  onReverse: () => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const primary = accounts.get(entry.accountId) ?? '—';
  const counterparty = entry.counterpartyName ?? (entry.counterpartyAccountId ? accounts.get(entry.counterpartyAccountId) ?? '—' : '—');
  const incoming = entry.kind === 'transfer' && entry.amount > 0;
  const purchaseId = entry.purchaseId;
  return (
    <SheetScrollView contentContainerStyle={financeStyles.body}>
      <FinanceLine label="Тип" value={entryLabel(entry)} />
      <FinanceLine label="Дата и время" value={financeDateTime(entry.occurredAt)} />
      {entry.dealDate ? <FinanceLine label="Дата сделки" value={shortDate(entry.dealDate)} /> : null}
      {entry.kind === 'transfer' ? <>
        <FinanceLine label="На счёт" value={incoming ? primary : counterparty} />
        <FinanceLine label="Со счёта" value={incoming ? counterparty : primary} />
      </> : <FinanceLine label="Счёт" value={primary} />}
      <FinanceLine label="Сумма" value={financeMoney(entry.amount)} />
      <FinanceLine label="Сотрудник" value={entry.actorName || '—'} />
      {purchaseId && onOpenPurchase ? <View style={financeStyles.stack}>
        <Text style={financeStyles.label} translate>Основание</Text>
        <FastPressable accessibilityRole="link" onPress={() => onOpenPurchase(purchaseId)}>
          <Text style={styles.link} translate>Открыть поставку</Text>
        </FastPressable>
      </View> : null}
      <FinanceLine label="Категория" value={categoryName ?? '—'} />
      <FinanceLine label="Комментарий" value={entry.note || '—'} />
      {entry.reversedAt ? <Text style={financeStyles.muted}>{'Удалена ' + financeDateTime(entry.reversedAt)}</Text> : null}
      {entry.editable || entry.detailsEditable ? <Button title="Редактировать" variant="secondary" onPress={onEdit} /> : null}
      {entry.reversible ? <Button title="Удалить транзакцию" variant="secondary" danger onPress={onReverse} /> : null}
    </SheetScrollView>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <Text style={styles.tag} translate>{children}</Text>;
}

export function AccountDirectory({ data, onOpenCashFlow }: { data: FinanceData; onOpenCashFlow?: (accountId: string) => void }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [ascending, setAscending] = useState(true);
  const [editor, setEditor] = useState<FinanceAccount | 'new' | null>(null);
  const [archive, setArchive] = useState<FinanceAccount>();
  const [trashOpen, setTrashOpen] = useState(false);
  const term = search.trim().toLocaleLowerCase('ru-RU');
  const accounts = data.accounts.filter((account) => (!type || account.type === type) && account.name.toLocaleLowerCase('ru-RU').includes(term))
    .sort((a, b) => ascending ? nameSort(a, b) : nameSort(b, a));
  const total = accounts.reduce((sum, account) => sum + (account.balance ?? 0), 0);
  return (
    <View style={financeStyles.stack}>
      <View style={financeStyles.toolbar}>
        <Field accessibilityLabel="Быстрый поиск" placeholder="Быстрый поиск" value={search} onChangeText={setSearch} containerStyle={styles.search} />
        <RegisterFilter active={!!type}>
          <Select title="Тип счёта" value={type} onChange={setType} options={[
            { value: '', label: 'Все счета' }, { value: 'cash', label: 'Наличные' }, { value: 'noncash', label: 'Безналичные' },
          ]} />
        </RegisterFilter>
      </View>
      {data.canManage ? <View style={financeStyles.toolbar}>
        <Button icon="trash" title="Корзина" size="md" variant="secondary" onPress={() => setTrashOpen(true)} />
        <Button title="Добавить счёт" size="md" onPress={() => setEditor('new')} />
      </View> : null}
      {accounts.length ? <View style={[financeStyles.card, styles.tableCard]}>
        <FastPressable accessibilityRole="button" onPress={() => setAscending((value) => !value)} style={[styles.tableRow, styles.tableHead]}>
          <Text style={[styles.cell, styles.headText, financeStyles.grow]} translate>{'Название' + (ascending ? ' ↑' : ' ↓')}</Text>
          <Text style={[styles.cell, styles.headText, styles.numeric]} translate>Баланс</Text>
        </FastPressable>
        {accounts.map((account) => (
          <View style={styles.listRow} key={account.id}>
            <View style={financeStyles.row}>
              <View style={[financeStyles.grow, styles.nameTags]}>
                <Text style={financeStyles.label}>{account.name}</Text>
                {account.isDefault ? <Tag>Для оплат</Tag> : null}
                {account.isCollection ? <Tag>Для инкассации</Tag> : null}
              </View>
              <Text style={[styles.value, styles.numeric, account.balance == null || account.balance === 0 ? styles.muted
                : account.balance < 0 ? styles.negative : null]}>{financeMoney(account.balance)}</Text>
            </View>
            <View style={financeStyles.row}>
              <Text style={[financeStyles.muted, financeStyles.grow]} translate>{account.type === 'cash' ? 'Наличные' : 'Безналичный счёт'}</Text>
              {data.canViewAll ? <View style={styles.actions}>
                {data.canManage ? <RowIcon icon="pencil" label={'Редактировать ' + account.name} onPress={() => setEditor(account)} /> : null}
                {onOpenCashFlow ? <FastPressable accessibilityRole="link" accessibilityLabel={'Движение денег: ' + account.name}
                  onPress={() => onOpenCashFlow(account.id)} style={styles.rowIcon}>
                  <Text style={styles.link}>→</Text>
                </FastPressable> : null}
                {data.canManage && !account.isDefault && !account.isCollection
                  ? <WarehouseRowMenu label={account.name} actions={[{ label: 'Удалить', danger: true, onAction: () => setArchive(account) }]} /> : null}
              </View> : null}
            </View>
          </View>
        ))}
        {data.canViewAll ? <View style={styles.totals}><FinanceLine label="Итого" value={financeMoney(total)} /></View> : null}
      </View> : <EmptyState text="Счета не найдены" />}
      {editor ? <AccountForm account={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} /> : null}
      {archive ? <ArchiveAccountForm account={archive} onClose={() => setArchive(undefined)} /> : null}
      {trashOpen ? <AccountTrash onClose={() => setTrashOpen(false)} /> : null}
    </View>
  );
}

function AccountTrash({ onClose }: { onClose: () => void }) {
  const trash = useTrashedFinanceAccounts();
  const { restoreAccount } = useFinanceWrites();
  return (
    <BottomSheet visible title="Корзина счетов" maxHeight="92%" onClose={onClose}>
      <SheetScrollView contentContainerStyle={financeStyles.body}>
        {trash.isPending ? <Loading /> : null}
        {trash.isError ? <FinanceQueryError error={trash.error} retry={() => void trash.refetch()} /> : null}
        {trash.isSuccess ? <Text style={financeStyles.heading} translate>Удалённые счета</Text> : null}
        {trash.isSuccess && !trash.data.length ? <EmptyState text="Корзина счетов пуста" /> : null}
        {trash.data?.map((account) => (
          <View style={financeStyles.card} key={account.id}>
            <FinanceLine label={account.name} value={financeMoney(account.balance)} />
            <Text style={financeStyles.muted} translate>{account.type === 'cash' ? 'Наличные' : 'Безналичный счёт'}</Text>
            <FinanceLine label="Дата удаления" value={financeDateTime(account.archivedAt)} />
            <Button size="md" title="Восстановить" accessibilityLabel={'Восстановить ' + account.name} variant="secondary" disabled={restoreAccount.isPending}
              onPress={() => restoreAccount.mutate(account.id)} />
          </View>
        ))}
        {restoreAccount.error ? <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(restoreAccount.error)}</Text> : null}
      </SheetScrollView>
    </BottomSheet>
  );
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
  const categories = data.categories;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const descendants = new Map<string | null, FinanceCategory[]>();
  for (const category of [...categories].sort((a, b) => a.name.localeCompare(b.name, 'ru') * (ascending ? 1 : -1))) {
    const parent = category.parentId && byId.has(category.parentId) ? category.parentId : null;
    descendants.set(parent, [...(descendants.get(parent) ?? []), category]);
  }
  const term = search.trim().toLocaleLowerCase('ru-RU');
  const matching = categories.filter((category) => (!kind || (kind === 'both' ? category.kind === 'both'
    : (kind === 'income' || kind === 'expense') && categoryAccepts(category, kind)))
    && category.name.toLocaleLowerCase('ru-RU').includes(term));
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
  const rows = flatten(null, 0);
  return (
    <View style={financeStyles.stack}>
      <View style={financeStyles.toolbar}>
        <Field accessibilityLabel="Быстрый поиск" placeholder="Быстрый поиск" value={search} onChangeText={setSearch} containerStyle={styles.search} />
        <RegisterFilter active={!!kind}>
          <Select title="Тип категории" value={kind} onChange={setKind} options={[
            { value: '', label: 'Все категории' }, { value: 'income', label: 'Доходы' }, { value: 'expense', label: 'Расходы' },
            { value: 'both', label: 'Доходы и расходы' },
          ]} />
        </RegisterFilter>
        {data.canManage ? <Button title="Добавить категорию" size="md" onPress={() => setEditor('new')} /> : null}
      </View>
      {setCategoryVisibility.isError ? <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(setCategoryVisibility.error)}</Text> : null}
      {rows.length ? <View style={[financeStyles.card, styles.tableCard]}>
        <FastPressable accessibilityRole="button" onPress={() => setAscending((value) => !value)} style={[styles.tableRow, styles.tableHead]}>
          <Text style={[styles.cell, styles.headText]} translate>{'Название' + (ascending ? ' ↑' : ' ↓')}</Text>
        </FastPressable>
        {rows.map(({ category, depth, hasChildren, open }) => {
          const automaticFee = isAutomaticFeeCategory(category);
          const access = [...category.positionIds.map((id) => positions.get(id)), ...category.userIds.map((id) => people.get(id))]
            .filter(Boolean).join(', ');
          return (
            <View style={styles.listRow} key={category.id}>
              <View style={[financeStyles.row, { paddingLeft: Math.min(depth, 4) * spacing.lg }]}>
                {hasChildren && !filtered ? (
                  <FastPressable accessibilityRole="button" accessibilityLabel={(open ? 'Свернуть ' : 'Раскрыть ') + category.name}
                    accessibilityState={{ expanded: open }} hitSlop={8} style={styles.expander}
                    onPress={() => setExpanded((items) => items.includes(category.id)
                      ? items.filter((item) => item !== category.id) : [...items, category.id])}>
                    <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
                  </FastPressable>
                ) : <View style={styles.expander} />}
                <Text style={[financeStyles.label, financeStyles.grow]}>{category.name}</Text>
                {data.canManage ? <View style={styles.actions}>
                  <RowIcon icon="pencil" label={'Редактировать ' + category.name} onPress={() => setEditor(category)} />
                  {!automaticFee ? <WarehouseRowMenu label={category.name}
                    actions={[{ label: 'Удалить', danger: true, onAction: () => setRemove(category) }]} /> : null}
                </View> : null}
              </View>
              <FinanceLine label="Допустимые транзакции" value={categoryType[category.kind]} />
              <CategorySwitch label="Показывать на кассе" name={category.name} checked={!!category.showOnPos} editable={data.canManage}
                disabled={setCategoryVisibility.isPending}
                onChange={() => setCategoryVisibility.mutate({ id: category.id, showOnPos: !category.showOnPos })} />
              <CategorySwitch label="Отображать в P&L" name={category.name} checked={category.showInProfitLoss !== false}
                editable={data.canManage && !automaticFee} disabled={setCategoryVisibility.isPending}
                onChange={() => setCategoryVisibility.mutate({ id: category.id, showInProfitLoss: category.showInProfitLoss === false })} />
              {access ? <FinanceLine label="Дополнительный доступ" value={access} /> : null}
            </View>
          );
        })}
      </View> : <EmptyState text="Категории транзакций не найдены" />}
      {editor ? <CategoryForm data={data} category={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} /> : null}
      {remove ? <RemoveCategoryForm category={remove} categories={data.categories} onClose={() => setRemove(undefined)} /> : null}
    </View>
  );
}

function CategorySwitch({ label, name, checked, editable, disabled, onChange }: {
  label: string; name: string; checked: boolean; editable: boolean; disabled: boolean; onChange: () => void;
}) {
  return (
    <View style={financeStyles.row}>
      <Text style={[financeStyles.muted, financeStyles.grow]} translate>{label}</Text>
      {editable ? <Toggle checked={checked} disabled={disabled} accessibilityLabel={label + ': ' + name} onChange={onChange} />
        : <Text style={financeStyles.label} translate>{checked ? 'Да' : 'Нет'}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { flex: 1, minWidth: 160 },
  tableCard: { padding: 0, gap: 0, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: 46 },
  tableHead: { minHeight: 40 },
  headText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  cell: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
  value: { color: colors.textPrimary, fontSize: fontSize.sm },
  muted: { color: colors.textMuted, fontSize: fontSize.sm },
  negative: { color: colors.danger },
  cardTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md },
  cardDate: { color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  actionsCell: { width: 76 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs },
  rowIcon: { padding: 6, borderRadius: 8 },
  link: { color: colors.primary, fontSize: fontSize.sm },
  totals: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.background },
  listRow: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  nameTags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  tag: { color: colors.textMuted, fontSize: fontSize.xs },
  expander: { width: 24, alignItems: 'center', justifyContent: 'center' },
});
