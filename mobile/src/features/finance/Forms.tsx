import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { DateField } from '@/components/DateField';
import { Select } from '@/components/Select';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button, Field, Loading } from '@/components/ui';
import { ScrollView, View } from '@/components/themed';
import { colors } from '@/theme';
import {
  useFinanceCategoryRemoval, useFinanceWrites,
  type AccountType, type CategoryKind, type FinanceAccount, type FinanceCategory, type FinanceData,
  type FinanceEntry, type TransactionKind,
} from './api';
import { FinanceForm, FinanceLine, FinanceQueryError, FinanceSegmented, MoneyField, SelectField, SwitchField, financeStyles, useFinanceTransactionPanelProps } from './components';
import { entryLabel, financeDateTime, financeDay, financeLocalTime, financeMoney, parseMoney } from './format';
import { acceptsTransaction, categoryChoices, choice, compatibleParent, isAutomaticFeeCategory, transactionDate, transactionTime } from './rules';

export const accountTypes: { value: AccountType; label: string }[] = [
  { value: 'cash', label: 'Наличные' }, { value: 'noncash', label: 'Безналичный счёт' },
];
export const categoryKinds: { value: CategoryKind; label: string }[] = [
  { value: 'income', label: 'Доход' }, { value: 'expense', label: 'Расход' }, { value: 'both', label: 'Доход и расход' },
];
export const transactionKinds: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: 'Расход' }, { value: 'income', label: 'Доход' }, { value: 'transfer', label: 'Перевод' },
];
const yesNo = [{ value: 'yes' as const, label: 'Да' }, { value: 'no' as const, label: 'Нет' }];

export function AccountForm({ account, onClose }: { account?: FinanceAccount; onClose: () => void }) {
  const { saveAccount } = useFinanceWrites();
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'noncash');
  const [balance, setBalance] = useState(() => (account?.openingBalance ?? 0).toFixed(2).replace('.', ','));
  const [isDefault, setDefault] = useState(account?.isDefault ?? false);
  const boundType = account?.isDefault || account?.isCollection || account?.hasCashShifts;
  const openingBalance = parseMoney(balance);
  const [initial] = useState(() => JSON.stringify([name, type, balance, isDefault]));
  return (
    <FinanceForm page title={account ? 'Редактирование счёта' : 'Добавление счёта'} onClose={onClose}
      changed={JSON.stringify([name, type, balance, isDefault]) !== initial}
      disabled={!name.trim() || openingBalance === null}
      submit={() => {
        const values = { name: name.trim(), type, openingBalance: openingBalance!, isDefault };
        return saveAccount.mutateAsync(account
          ? { id: account.id, values: { ...values, type: type === account.type ? undefined : type } }
          : { values });
      }}>
      <Field label="Название" value={name} onChangeText={setName} maxLength={120} />
      <Field label="Валюта" value="Кыргызский сом (KGS)" editable={false} />
      <SelectField label="Тип" value={type} options={accountTypes} onChange={setType} disabled={boundType} />
      {boundType ? <Text style={financeStyles.muted} translate>Тип зафиксирован привязкой счёта к оплатам, инкассации или кассовым сменам.</Text> : null}
      <MoneyField label="Начальный баланс" value={balance} onChange={setBalance} />
      <Text style={financeStyles.muted} translate>Остаток до первых операций. Для уже сверенной кассы исправится актуализация при первом открытии; фактические остатки смен сохранятся.</Text>
      {account?.isCollection ? <FinanceLine label="Зачисление продаж" value="Сейф для инкассаций" /> : (
        <SwitchField label={'Счёт для ' + (type === 'cash' ? 'наличных' : 'безналичных') + ' оплат'} checked={isDefault}
          onChange={setDefault} disabled={account?.isDefault} />
      )}
    </FinanceForm>
  );
}

export function ArchiveAccountForm({ account, onClose }: { account: FinanceAccount; onClose: () => void }) {
  const { archiveAccount } = useFinanceWrites();
  return (
    <FinanceForm modal={448} title="Удаление счёта" submitLabel="Удалить" danger onClose={onClose} cancelLabel="Отмена"
      submit={() => archiveAccount.mutateAsync(account.id)}>
      <Text style={financeStyles.label}>{'Удалить счёт «' + account.name + '»?'}</Text>
      <Text style={financeStyles.muted} translate>Счёт и его транзакции будут перемещены в корзину. Их можно восстановить в течение 30 дней.</Text>
    </FinanceForm>
  );
}

/** PWA GrantList: a bordered list of checkboxes that scrolls after five rows. */
function GrantList({ label, options, value, onChange }: {
  label: string; options: { id: string; name: string }[]; value: string[]; onChange: (ids: string[]) => void;
}) {
  if (!options.length) return null;
  return <View style={financeStyles.group}>
    <Text style={financeStyles.label} translate>{label}</Text>
    <ScrollView nestedScrollEnabled style={styles.grants} contentContainerStyle={styles.grantRows}>
      {options.map(({ id, name }) => <FormCheckbox key={id} checked={value.includes(id)} accessibilityLabel={name}
        onChange={(checked) => onChange(checked ? [...value, id] : value.filter((item) => item !== id))}>
        <Text>{name}</Text>
      </FormCheckbox>)}
    </ScrollView>
  </View>;
}

export function CategoryForm({ data, category, onClose }: { data: FinanceData; category?: FinanceCategory; onClose: () => void }) {
  const { saveCategory } = useFinanceWrites();
  const [name, setName] = useState(category?.name ?? '');
  const [income, setIncome] = useState(() => !!category && (category.kind === 'income' || category.kind === 'both'));
  const [expense, setExpense] = useState(() => !!category && (category.kind === 'expense' || category.kind === 'both'));
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [showOnPos, setShowOnPos] = useState(category?.showOnPos ?? false);
  const [showInProfitLoss, setShowInProfitLoss] = useState(category?.showInProfitLoss ?? true);
  const [userIds, setUserIds] = useState(category?.userIds ?? []);
  const [positionIds, setPositionIds] = useState(category?.positionIds ?? []);
  const automaticFee = isAutomaticFeeCategory(category);
  const kind: CategoryKind = income ? (expense ? 'both' : 'income') : 'expense';
  const parents = categoryChoices(data.categories, (parent) => compatibleParent(data.categories, parent, category?.id));
  const employees = data.employees.filter(({ adminAccess }) => adminAccess);
  const snapshot = JSON.stringify([name, income, expense, parentId, showOnPos, showInProfitLoss, userIds, positionIds]);
  const [initial] = useState(snapshot);
  return (
    <FinanceForm page title={category ? 'Редактирование категории' : 'Добавление категории транзакций'} onClose={onClose}
      changed={snapshot !== initial}
      disabled={!name.trim() || (!income && !expense) || (!!parentId && !parents.some(({ value }) => value === parentId))}
      submit={() => saveCategory.mutateAsync({ id: category?.id, values: {
        name: name.trim(), kind, parentId: parentId || null, showOnPos, showInProfitLoss, userIds, positionIds,
      } })}>
      <Field label="Название" value={name} onChangeText={setName} maxLength={120} />
      <SelectField label="Родительская категория" value={parentId} options={[{ value: '', label: 'Главный уровень' }, ...parents]} onChange={setParentId} />
      <Text style={financeStyles.label} translate>Допустимые транзакции</Text>
      <SwitchField label="Доходы" checked={income} onChange={setIncome} disabled={automaticFee} />
      <SwitchField label="Расходы" checked={expense} onChange={setExpense} disabled={automaticFee} />
      <Text style={financeStyles.label} translate>Показывать на кассе</Text>
      <FinanceSegmented label="Показывать на кассе" value={showOnPos ? 'yes' : 'no'} options={yesNo} onChange={(value) => setShowOnPos(value === 'yes')} />
      <Text style={financeStyles.muted} translate>При выборе «Да» кассир сможет выбрать эту категорию при внесении или расходе наличных в кассовой смене.</Text>
      <Text style={financeStyles.label} translate>Отображать в P&L</Text>
      {automaticFee ? <Text style={financeStyles.muted} translate>Да. Сюда попадает комиссия при закрытии кассовой смены.</Text>
        : <FinanceSegmented label="Отображать в P&L" value={showInProfitLoss ? 'yes' : 'no'} options={yesNo}
          onChange={(value) => setShowInProfitLoss(value === 'yes')} />}
      {data.canEditPermissions ? (
        <View style={[financeStyles.stack, financeStyles.divider]}>
          <Text style={financeStyles.heading} translate>Ограниченный доступ к категории</Text>
          <GrantList label="Должности" options={data.positions} value={positionIds} onChange={setPositionIds} />
          <GrantList label="Сотрудники" options={employees} value={userIds} onChange={setUserIds} />
          <Text style={financeStyles.muted} translate>Для сотрудников без полного доступа к финансам. Полный доступ к разделу «Финансы» задаётся в должности и разрешает операции по всем категориям.</Text>
        </View>
      ) : null}
    </FinanceForm>
  );
}

export function RemoveCategoryForm({ category, categories, onClose }: { category: FinanceCategory; categories: FinanceCategory[]; onClose: () => void }) {
  const { deleteCategory } = useFinanceWrites();
  const removal = useFinanceCategoryRemoval(category.id);
  const [replacementId, setReplacementId] = useState('');
  const context = removal.data;
  const replacements = categoryChoices(categories, (candidate) => context?.replacementIds.includes(candidate.id) ?? false);
  const needsReplacement = (context?.entryCount ?? 0) > 0;
  return (
    <FinanceForm modal={448} title="Удаление категории" submitLabel="Удалить" danger onClose={onClose} cancelLabel="Отмена"
      disabled={!context || removal.isError || (needsReplacement && !replacements.some(({ value }) => value === replacementId))}
      submit={() => deleteCategory.mutateAsync({ id: category.id, replacementId: replacementId || undefined })}>
      <Text style={financeStyles.label}>{'Удалить категорию «' + category.name + '»?'}</Text>
      {removal.isPending ? <Loading /> : null}
      {removal.isError ? <FinanceQueryError error={removal.error} retry={() => void removal.refetch()} /> : null}
      {context ? (
        <>
          {needsReplacement ? <>
            <Text style={financeStyles.muted} translate>Выберите, куда перенести транзакции. Суммы и остатки по счетам сохранятся.</Text>
            {replacements.length ? (
              <Select title="Категория для переноса" placeholder="Выберите категорию" value={replacementId} onChange={setReplacementId}
                options={replacements} searchable={replacements.length > 8} />
            ) : <Text accessibilityRole="alert" style={financeStyles.error} translate>Сначала создайте категорию, подходящую для переноса транзакций.</Text>}
          </> : null}
          {context.childCount > 0 ? <Text style={financeStyles.muted} translate>Подкатегории перейдут на уровень выше.</Text> : null}
        </>
      ) : null}
    </FinanceForm>
  );
}

export function TransactionForm({ data, entry, initialAccountId, initialCategoryId, onClose, onComplete }: {
  data: FinanceData;
  entry?: FinanceEntry;
  initialAccountId?: string;
  initialCategoryId?: string;
  onClose: () => void;
  onComplete?: () => void;
}) {
  const { postTransaction, editTransactionDetails } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const owner = data.canManage;
  const kinds = transactionKinds.filter(({ value }) => value === 'transfer' ? owner && data.accounts.length > 1
    : owner || data.categories.some((category) => acceptsTransaction(category, value)));
  const initialCategory = data.categories.find(({ id }) => id === (entry?.categoryId ?? initialCategoryId));
  const incoming = entry?.kind === 'transfer' && entry.amount > 0;
  const [kind, setKind] = useState<TransactionKind>(() => {
    if (entry?.kind === 'income' || entry?.kind === 'expense' || entry?.kind === 'transfer') return entry.kind;
    if (initialCategory?.kind === 'income') return 'income';
    return kinds.some(({ value }) => value === 'expense') ? 'expense' : kinds[0]?.value ?? 'expense';
  });
  const [accountId, setAccountId] = useState(() => {
    const id = entry ? incoming ? entry.counterpartyAccountId : entry.accountId : initialAccountId;
    return data.accounts.find((account) => account.id === id)?.id ?? '';
  });
  const [destinationAccountId, setDestination] = useState(() => (incoming ? entry?.accountId : entry?.counterpartyAccountId) ?? '');
  const [categoryId, setCategoryId] = useState(initialCategory?.id ?? '');
  const [amount, setAmount] = useState(entry ? String(Math.abs(entry.amount)).replace('.', ',') : '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [initialTimestamp] = useState(() => financeLocalTime(entry ? new Date(entry.occurredAt) : undefined));
  const [date, setDate] = useState(initialTimestamp.slice(0, 10));
  const [hour, setHour] = useState(initialTimestamp.slice(11, 13));
  const [minute, setMinute] = useState(initialTimestamp.slice(14, 16));
  const [separateDealDate, setSeparateDealDate] = useState(!!entry?.dealDate);
  const [dealDate, setDealDate] = useState(entry?.dealDate?.slice(0, 10) ?? initialTimestamp.slice(0, 10));
  const hasDealDate = kind !== 'transfer' && separateDealDate;
  const validAmount = parseMoney(amount);
  const time = transactionTime(hour, minute);
  const timestamp = time ? transactionDate(date, time) : null;
  const snapshot = JSON.stringify([kind, accountId, categoryId, destinationAccountId, amount, date, hour, minute, note, hasDealDate && dealDate]);
  const [initialSnapshot] = useState(snapshot);
  const futureTimestamp = !!timestamp && timestamp.getTime() > Date.now();
  const accountOptions = data.accounts.map(choice);
  const eligible = categoryChoices(data.categories, (category) => acceptsTransaction(category, kind));
  const validAccount = accountOptions.some(({ value }) => value === accountId);
  const validRoute = kind === 'transfer'
    ? accountId !== destinationAccountId && accountOptions.some(({ value }) => value === destinationAccountId)
    : categoryId ? eligible.some(({ value }) => value === categoryId) : owner;
  const validDealDate = !hasDealDate || /^\d{4}-\d{2}-\d{2}$/.test(dealDate);
  return (
    <FinanceForm transactionDialog title={entry ? 'Редактирование транзакции' : 'Добавить транзакцию'} onClose={onClose} onComplete={onComplete}
      changed={snapshot !== initialSnapshot} cancelLabel="Отменить"
      disabled={!validAmount || validAmount <= 0 || !timestamp || futureTimestamp || !validAccount || !validRoute
        || !validDealDate || !kinds.some(({ value }) => value === kind)}
      submit={() => {
        const values = {
          kind, accountId, amount: validAmount!,
          destinationAccountId: kind === 'transfer' ? destinationAccountId : undefined,
          categoryId: kind !== 'transfer' ? categoryId || undefined : undefined,
          note: note.trim() || undefined,
          occurredAt: date + 'T' + time === initialTimestamp ? undefined : timestamp?.toISOString(),
          dealDate: hasDealDate ? dealDate : null,
        };
        return entry ? editTransactionDetails.mutateAsync({ id: entry.id, values }) : postTransaction.mutateAsync({ ...values, requestKey });
      }}>
      <Text style={financeStyles.label} translate>Тип</Text>
      <FinanceSegmented label="Тип" value={kind} options={kinds} onChange={(value) => {
        setKind(value);
        if (!data.categories.some((category) => category.id === categoryId && acceptsTransaction(category, value))) setCategoryId('');
      }} />
      <MoneyField label="Сумма" value={amount} onChange={setAmount} />
      <SelectField label={kind === 'income' ? 'На счёт' : 'Со счёта'} value={accountId}
        options={[{ value: '', label: 'Выберите счёт' }, ...accountOptions]}
        onChange={(value) => { setAccountId(value); if (kind === 'transfer' && value === destinationAccountId) setDestination(''); }} />
      {kind === 'transfer' ? (
        <SelectField label="На счёт" value={destinationAccountId} onChange={setDestination}
          options={[{ value: '', label: 'Выберите счёт' }, ...accountOptions.filter(({ value }) => value !== accountId)]} />
      ) : (
        <SelectField label="Категория" value={categoryId} onChange={setCategoryId}
          options={[{ value: '', label: owner ? 'Без категории' : 'Выберите категорию' }, ...eligible]} />
      )}
      <View style={[financeStyles.row, styles.dateTime]}>
        <DateField label="Дата транзакции" value={date} onChangeText={setDate} maximumDate={new Date(financeDay() + 'T12:00:00')}
          containerStyle={financeStyles.grow} />
        <Field accessibilityLabel="Часы транзакции" value={hour} onChangeText={setHour} maxLength={2} keyboardType="number-pad"
          onBlur={() => setHour((value) => value.length === 1 ? '0' + value : value)} style={styles.timePart} />
        <Text style={styles.timeSeparator} accessibilityElementsHidden importantForAccessibility="no">:</Text>
        <Field accessibilityLabel="Минуты транзакции" value={minute} onChangeText={setMinute} maxLength={2} keyboardType="number-pad"
          onBlur={() => setMinute((value) => value.length === 1 ? '0' + value : value)} style={styles.timePart} />
      </View>
      {futureTimestamp ? <Text accessibilityRole="alert" style={financeStyles.error} translate>Дата и время транзакции ещё не наступили.</Text> : null}
      {kind !== 'transfer' ? <>
        <SwitchField label="Дата сделки другая" checked={separateDealDate} onChange={(checked) => {
          setSeparateDealDate(checked);
          if (checked && !entry?.dealDate) setDealDate(date);
        }} />
        {hasDealDate ? <DateField label="Дата сделки" value={dealDate} onChangeText={setDealDate} /> : null}
      </> : null}
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} />
    </FinanceForm>
  );
}

/** PWA TransactionDetail: one dialog; the category and the comment are fields in it when the transaction allows it. */
export function TransactionDetail({ entry, data, accountNames, onClose, onOpenPurchase }: {
  entry: FinanceEntry;
  data: FinanceData;
  accountNames: Map<string, string>;
  onClose: () => void;
  onOpenPurchase?: (purchaseId: string) => void;
}) {
  const { editTransaction } = useFinanceWrites();
  const panel = useFinanceTransactionPanelProps();
  const [categoryId, setCategoryId] = useState(entry.categoryId ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  const [reversing, setReversing] = useState(false);
  const owner = data.canManage;
  const kind = entry.kind === 'income' || (entry.kind !== 'expense' && entry.amount >= 0) ? 'income' : 'expense';
  const options = categoryChoices(data.categories, (category) => category.id === entry.categoryId || acceptsTransaction(category, kind));
  const changed = categoryId !== (entry.categoryId ?? '') || note.trim() !== (entry.note ?? '');
  const primary = accountNames.get(entry.accountId) ?? '—';
  const counterparty = entry.counterpartyName ?? (entry.counterpartyAccountId ? accountNames.get(entry.counterpartyAccountId) ?? '—' : '—');
  const incoming = entry.kind === 'transfer' && entry.amount > 0;
  const purchaseId = entry.purchaseId;
  if (reversing) return <ReverseTransactionForm entry={entry} onClose={() => setReversing(false)} onComplete={onClose} />;
  const fields = <>
    <FinanceLine label="Тип" value={entryLabel(entry)} />
    <FinanceLine label="Дата и время" value={financeDateTime(entry.occurredAt)} />
    {entry.dealDate ? <FinanceLine label="Дата сделки" value={entry.dealDate.slice(0, 10).split('-').reverse().join('.')} /> : null}
    {entry.kind === 'transfer' ? <>
      <FinanceLine label="На счёт" value={incoming ? primary : counterparty} />
      <FinanceLine label="Со счёта" value={incoming ? counterparty : primary} />
    </> : <FinanceLine label="Счёт" value={primary} />}
    <FinanceLine label="Сумма" value={financeMoney(entry.amount)} />
    <FinanceLine label="Сотрудник" value={entry.actorName || '—'} />
    {purchaseId && onOpenPurchase ? <View style={financeStyles.row}>
      <Text style={[financeStyles.muted, financeStyles.grow]} translate>Основание</Text>
      <FastPressable accessibilityRole="link" onPress={() => { onClose(); onOpenPurchase(purchaseId); }}>
        <Text style={styles.link} translate>Открыть поставку</Text>
      </FastPressable>
    </View> : null}
    {entry.editable ? <>
      <SelectField label="Категория" value={categoryId} onChange={setCategoryId}
        options={[{ value: '', label: owner ? 'Без категории' : 'Выберите категорию' }, ...options]} />
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
    </> : <>
      <FinanceLine label="Категория" value={data.categories.find(({ id }) => id === entry.categoryId)?.name ?? '—'} />
      <FinanceLine label="Комментарий" value={entry.note || '—'} />
    </>}
    {entry.reversedAt ? <Text style={financeStyles.muted}><Text translate>Удалена</Text>{' ' + financeDateTime(entry.reversedAt)}</Text> : null}
    {entry.reversible ? <Button title="Удалить транзакцию" variant="secondary" size="md" disabled={changed} onPress={() => setReversing(true)} /> : null}
  </>;
  return entry.editable ? <FinanceForm transactionDialog title="Редактирование транзакции" onClose={onClose} changed={changed} cancelLabel="Отменить"
    disabled={(!owner && !categoryId) || !changed}
    submit={() => editTransaction.mutateAsync({ id: entry.id, categoryId: categoryId || null, note: note.trim() })}>{fields}</FinanceForm>
    : <BottomSheet {...panel} visible title="Транзакция" maxHeight="90%" onClose={onClose}>
      <SheetScrollView contentContainerStyle={financeStyles.body}>{fields}</SheetScrollView>
    </BottomSheet>;
}

/** The transaction is no longer in the period or the user may not see it. */
export function TransactionUnavailable({ onClose }: { onClose: () => void }) {
  return <BottomSheet visible title="Транзакция недоступна" onClose={onClose}>
    <Text accessibilityRole="alert" style={financeStyles.muted} translate>Проверьте период или права доступа к транзакции.</Text>
  </BottomSheet>;
}

export function ReverseTransactionForm({ entry, onClose, onComplete }: { entry: FinanceEntry; onClose: () => void; onComplete?: () => void }) {
  const { reverseTransaction } = useFinanceWrites();
  return (
    <FinanceForm modal={448} title="Удалить транзакцию?" submitLabel="Удалить" danger onClose={onClose} onComplete={onComplete}
      cancelLabel="Отмена" submit={() => reverseTransaction.mutateAsync({ id: entry.id, reason: 'Удалено из журнала транзакций' })}>
      <Text style={financeStyles.muted} translate>Транзакция исчезнет из текущего списка, а баланс счёта пересчитается.</Text>
    </FinanceForm>
  );
}

const styles = StyleSheet.create({
  dateTime: { alignItems: 'flex-end' },
  timePart: { width: 48, paddingHorizontal: 4, textAlign: 'center', fontVariant: ['tabular-nums'] },
  timeSeparator: { paddingBottom: 12 },
  grants: { maxHeight: 176, borderWidth: 1, borderColor: colors.border, borderRadius: 6 },
  grantRows: { gap: 8, padding: 12 },
  link: { color: colors.primary },
});
