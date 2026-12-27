import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, type TextInputProps, type TextStyle } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { PwaIcon } from '@/components/PwaIcon';
import { DateField } from '@/components/DateField';
import { Select, AnchoredSelectScope } from '@/components/Select';
import { Button, Loading, Toggle } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { financeDay, parseMoney } from '@/features/finance/format';
import { useCategories } from '@/services/api/waiter';
import { parseIsoDate } from '@/utils/calendarDate';
import { useAuth } from '@/store/auth';
import { ACTION_KEYS, ACTION_LABELS, getDefaultPermissionsByRole, OFFICE_FULL_ONLY, OFFICE_KEYS, OFFICE_LABELS, OFFICE_VIEW_ONLY, READ_ONLY_SECTION_KEYS, resolvePermissions,
  SECTION_LABELS, SECTION_WRITE_ACTIONS, TILL_POWERS } from '@/lib/permissions';
import { useAdminSettings } from '@/services/api/settings';
import { useStaffPositionMutations, useStaffPositions, type PositionRole, type PositionSalary, type StaffPosition } from '@/services/api/positions';
import { colors, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ReorderableColumnMenu } from './ColumnPopover';
import { CommissionLabel, isCommission } from './CommissionLabel';
import { DocumentField } from './DocumentField';
import { EditorTabsHeader } from './EditorTabsHeader';
import { printTableReport } from './MenuWorkspaceUi';
import { shareCsv } from './print';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { WarehouseDirectorySearch, WarehouseDirectorySort } from './WarehouseDirectoryTable';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { POSITION_SECTIONS, positionAccessParts, SECTION_ACTIONS } from './position-permissions';
import type { ActionKey, EmployeePermissions, OfficeKey, OwnerOperations, Role, SectionKey } from '@/types';

const SECTIONS = POSITION_SECTIONS;
const TERMINAL_ACTIONS: ActionKey[] = ['acceptOrderPayments', 'viewAllOrders', 'printReceipts', 'requestReceiptPrints', 'createDeliveryOrders', 'financeCashShifts'];
const MONEY_RATES = [
  ['hourly', 'За час, с'], ['perShift', 'За смену, с'], ['monthly', 'За месяц, с'],
] as const satisfies readonly [keyof PositionSalary, string][];
const PERCENT_RATES = [
  ['personalPercent', 'Процент от личных продаж'], ['shiftPercent', 'Процент от продаж за смену'],
] as const satisfies readonly [keyof PositionSalary, string][];
const RATES = [...MONEY_RATES, ...PERCENT_RATES];
const COMMISSIONS = [['personalPercent', 'Личный процент'], ['shiftPercent', 'Процент за смену']] as const;
const TABS = [
  { key: 'general', label: 'Общие данные' },
  { key: 'admin', label: 'Админ-панель' },
  { key: 'terminal', label: 'Касса' },
] as const;
const LEVELS = [
  { key: 'none', label: 'Нет доступа' },
  { key: 'view', label: 'Просмотр' },
  { key: 'full', label: 'Полный доступ' },
] as const;
const ACTION_OPTIONS = [
  { key: 'denied', label: 'Запрещено' },
  { key: 'allowed', label: 'Разрешено' },
] as const;
const SCREENS: { value: PositionRole; label: string }[] = [
  { value: 'ADMIN', label: 'Не используется' },
  { value: 'KITCHEN', label: 'Кухня' },
  { value: 'BAR', label: 'Бар' },
];
/** What the rights of the till give, as the PWA explains them under the name. */
const TERMINAL_NOTES: Partial<Record<ActionKey, string>> = {
  viewAllOrders: 'Открытые заказы, столы и архив чеков всех сотрудников. Без этого права — только свои.',
  printReceipts: 'Чеки и счета своих заказов, а с правом «Просматривать все заказы» — любых. Ещё принимает заявки официантов на печать.',
  requestReceiptPrints: 'Если сам не печатает: счёт или чек по его заявке печатает касса, сразу или когда нажмёт кассир.',
  tillCancel: 'На любом этапе, пока заказ не оплачен. Без этого права — заявка администратору, когда блюдо уже готово.',
  tillEdit: 'Без этого права — только на этапах, открытых в «Настройки → Заказы → Права официантов».',
  tillRefunds: 'Сразу и за любой день; заявки официантов подтверждает и отклоняет сам в «Архиве чеков». Без этого права — заявка администратору.',
};
/** What each part of the register's back office gives, as the PWA explains it under the name. */
const OFFICE_NOTES: Partial<Record<OfficeKey, string>> = {
  cashShifts: 'История кассовых смен и их операции. Полный доступ — ещё и исправление операций и пересчёта.',
  transactions: 'Свои доходы и расходы в категориях, которые открыты должности в «Финансы → Категории». Отчёты и счета не видны.',
  supplies: 'Приход товара от поставщиков. Просмотр — только список поставок.',
  warehouse: 'Остатки, списания, перемещения, инвентаризации и техкарты. Утверждение и настройки склада остаются у администратора.',
  staff: 'Список сотрудников. Должности и права меняет только владелец.',
  shifts: 'Начинать и завершать рабочие смены сотрудников, принимать и отклонять заявки на начало смены.',
};
/** A back-office right that only acts: no or yes, stored as «full». */
const OFFICE_GRANT_LEVELS = [
  { key: 'none', label: 'Запрещено' },
  { key: 'full', label: 'Разрешено' },
] as const;
type Level = (typeof LEVELS)[number]['key'];
type EditorTab = (typeof TABS)[number]['key'];

function initialPermissions(position: StaffPosition | null): EmployeePermissions {
  if (position) return resolvePermissions(position.role, position.permissions);
  const current = getDefaultPermissionsByRole('ADMIN');
  for (const key of Object.keys(current.sections) as SectionKey[]) current.sections[key] = false;
  for (const key of Object.keys(current.actions) as ActionKey[]) current.actions[key] = false;
  current.actions.acceptOrderPayments = true;
  current.actions.requestReceiptPrints = true;
  return { ...current, adminAccess: false, terminalAccess: false };
}

const ACCESS_FILTERS = [
  { value: '', label: 'Все должности' },
  { value: 'terminal', label: 'Доступ к кассе' },
  { value: 'admin', label: 'Доступ к админ-панели' },
  { value: 'production', label: 'Экран приготовления' },
] as const;
type AccessFilter = typeof ACCESS_FILTERS[number]['value'];
const COLUMN_LABELS = { name: 'Название должности', access: 'Права доступа', employees: 'Сотрудники' } as const;
type PositionColumn = keyof typeof COLUMN_LABELS;
const COLUMN_KEYS = Object.keys(COLUMN_LABELS) as PositionColumn[];
const ROLE_DOTS: Record<Role, string> = {
  OWNER: colors.success, ADMIN: colors.primary, WAITER: colors.primary, KITCHEN: colors.success, BAR: colors.warning,
};

export function PositionsPanel({ enabled = true }: { enabled?: boolean }) {
  const owner = useAuth((state) => state.user?.role === 'OWNER');
  const t = useT();
  const { width } = useWindowDimensions();
  const positions = useStaffPositions(enabled && owner);
  const accessSummary = (role: Role, permissions?: EmployeePermissions) => positionAccessParts(role, permissions).map((part) => t(part)).join(', ');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AccessFilter>('');
  const [ascending, setAscending] = useState(true);
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [deleting, setDeleting] = useState<StaffPosition | null>(null);
  const [editingOwner, setEditingOwner] = useState(false);
  const [storedColumns, setColumns] = useColumnPreference<PositionColumn>('staff-positions', COLUMN_KEYS);
  const cards = useRecordCards();
  const { canAction } = usePermissions();
  const push = useNotifications((state) => state.push);
  if (!enabled) return null;
  if (!owner) return <Text accessibilityRole="alert" translate>Должностями управляет владелец заведения.</Text>;
  const saved = positions.data ?? [];
  const term = search.trim().toLocaleLowerCase('ru');
  const rows = [
    { id: 'system:OWNER', name: 'Владелец', role: 'OWNER' as const, position: null },
    ...saved.map((position) => ({ ...position, position })),
  ].filter(({ name, role, position }) => {
    const access = resolvePermissions(role, position?.permissions);
    return name.toLocaleLowerCase('ru').includes(term) && (!filter || (filter === 'terminal' ? access.terminalAccess
      : filter === 'admin' ? access.adminAccess : role === 'KITCHEN' || role === 'BAR'));
  }).sort((left, right) => left.name.localeCompare(right.name, 'ru') * (ascending ? 1 : -1));
  const known = storedColumns.filter((key) => COLUMN_KEYS.includes(key));
  const columns = known.length ? known : COLUMN_KEYS;
  type Row = (typeof rows)[number];
  const open = (id: string) => setEditing({ id });
  const report = async (print: boolean) => {
    const value = ({ name, role, position }: Row, key: PositionColumn) => key === 'name' ? position ? name : t(name)
      : key === 'access' ? accessSummary(role, position?.permissions) : position ? String(position.employees) : '';
    const headings = columns.map((key) => t(COLUMN_LABELS[key]));
    const data = rows.map((row) => columns.map((key) => value(row, key)));
    try {
      if (print) await printTableReport(t('Должности'), '', headings, data);
      // A name starting like a formula stays text in a spreadsheet, as in the PWA file.
      else await shareCsv(t('Должности'), [headings, ...data.map((row) => row.map((cell) => /^\s*[=+@\-]/.test(cell) ? "'" + cell : cell))]);
    } catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  };
  const nameCell = ({ id, name, role, position }: Row) => <FastPressable disabled={!position} accessibilityRole={position ? 'button' : undefined}
    onPress={() => open(id)} style={styles.roleName}>
    <View style={[styles.roleDot, { backgroundColor: ROLE_DOTS[role] }]} />
    <Text style={styles.cell} translate={!position}>{name}</Text>
  </FastPressable>;
  const actions = ({ id, name, position }: Row) => <RowActions>
    <RowActionButton kind="edit" label={position ? `${t('Редактировать должность')} ${name}` : t('Редактировать права владельца')}
      onPress={() => position ? open(id) : setEditingOwner(true)} />
    <RowActionsMenu label={`${t('Другие действия')}: ${name}`}
      actions={position ? [{ label: 'Удалить', danger: true, onAction: () => setDeleting(position) }] : []} />
  </RowActions>;
  const columnStyle = (key: PositionColumn) => key === 'name' ? styles.nameColumn : key === 'access' ? styles.access : styles.count;
  const editingPosition = editing?.id ? saved.find(({ id }) => id === editing.id) : undefined;
  return <View style={styles.surface}>
    <WorkspaceHeaderCount count={positions.isSuccess ? rows.length : undefined} />
    <WorkspaceHeaderActions>
      {positions.isSuccess ? <>
        <ReorderableColumnMenu columns={columns} available={COLUMN_KEYS} defaults={COLUMN_KEYS} label={(key) => COLUMN_LABELS[key]}
          onChange={(selected) => setColumns(selected)} />
        {canAction('exportReports') ? <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт"
          disabled={!rows.length} onPress={() => void report(false)} /> : null}
        <ToolButton icon={<PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать" disabled={!rows.length} onPress={() => void report(true)} />
      </> : null}
      <Button title="Добавить" size="md" accessibilityLabel="Добавить должность" onPress={() => setEditing({})} />
    </WorkspaceHeaderActions>
    {positions.isSuccess ? <AnchoredSelectScope>
      <View style={[styles.toolbar, cards && styles.toolbarPhone]}>
        <View style={cards ? styles.searchPhone : styles.search}>
          <WarehouseDirectorySearch label="Поиск должностей" placeholder="Быстрый поиск" value={search} onChange={setSearch} />
        </View>
        <Select title="Фильтр должностей" options={[...ACCESS_FILTERS]} value={filter} onChange={setFilter} />
        {search || filter ? <FastPressable accessibilityRole="button" onPress={() => { setSearch(''); setFilter(''); }} style={styles.reset}>
          <Text style={styles.resetText} translate>Сбросить</Text>
        </FastPressable> : null}
      </View>
    </AnchoredSelectScope> : null}
    {positions.isPending ? <AdminLoadingSkeleton /> : positions.isError ? <View style={styles.notice}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(positions.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void positions.refetch()} />
    </View> : <>
      <View style={[styles.item, styles.columns]}>
        {(cards ? ['name'] as const : columns).map((key) => key === 'name' ? <View key={key} style={styles.nameColumn}>
          <WarehouseDirectorySort name={COLUMN_LABELS.name} ascending={ascending} onToggle={() => setAscending((value) => !value)} />
        </View> : <Text key={key} style={[styles.columnText, columnStyle(key)]} translate>{COLUMN_LABELS[key]}</Text>)}
        {cards ? null : <View style={styles.actionSpace} />}
      </View>
      {rows.map((row, index) => cards ? <RecordCard key={row.id} first={!index} title={nameCell(row)} trailing={actions(row)}>
        {columns.map((key) => key === 'access' ? <RecordMetric key={key} label={COLUMN_LABELS.access} wide value={accessSummary(row.role, row.position?.permissions)} />
          : key === 'employees' ? <RecordMetric key={key} label={COLUMN_LABELS.employees} value={row.position?.employees ?? '—'} /> : null)}
      </RecordCard> : <View key={row.id} style={styles.item}>
        {columns.map((key) => key === 'name' ? <View key={key} style={styles.nameColumn}>{nameCell(row)}</View>
          : <Text key={key} style={[styles.cell, columnStyle(key)]}>
            {key === 'access' ? accessSummary(row.role, row.position?.permissions) : row.position?.employees ?? '—'}</Text>)}
        <View style={styles.actionSpace}>{actions(row)}</View>
      </View>)}
      {!rows.length ? <Text style={styles.empty} translate>Должности не найдены</Text> : null}
    </>}
    {editingOwner ? <OwnerOperationsEditor onClose={() => setEditingOwner(false)} /> : null}
    {editing ? editing.id && !editingPosition ? <BottomSheet visible title="Должность" presentation={width >= 768 ? 'dialog' : 'bottom'}
      onClose={() => setEditing(null)} footer={<Button title="Закрыть" variant="secondary" onPress={() => setEditing(null)} />}>
      {positions.isPending ? <Loading /> : positions.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(positions.error)}</Text>
        : <Text translate>Должность по этой ссылке не найдена.</Text>}
    </BottomSheet> : <PositionEditor key={editingPosition?.id ?? 'new'} position={editingPosition ?? null} onClose={() => setEditing(null)} /> : null}
    {deleting ? <DeletePosition position={deleting} positions={saved} onClose={() => setDeleting(null)} /> : null}
  </View>;
}

const ownerOperations = [
  ['refunds', 'Оформлять возвраты и рассматривать заявки на возврат'],
  ['cancelOrders', 'Отменять заказы'],
  ['cancelItems', 'Отменять блюда и подтверждать заявки на отмену'],
  ['printRequests', 'Отправлять и обрабатывать заявки на печать'],
] as const satisfies readonly [keyof OwnerOperations, string][];

function OwnerOperationsEditor({ onClose }: { onClose: () => void }) {
  const { width } = useWindowDimensions();
  const permissions = useAuth((state) => state.user?.permissions);
  const updateUser = useAuth((state) => state.updateUser);
  const [values, setValues] = useState<OwnerOperations>(() => resolvePermissions('OWNER', permissions).ownerOperations!);
  const save = useMutation({
    mutationFn: async () => (await api.patch<OwnerOperations>('/admin/positions/owner-operations', values)).data,
    onSuccess: (operations) => {
      updateUser({ permissions: { ...getDefaultPermissionsByRole('OWNER'), ownerOperations: operations } });
      onClose();
    },
  });
  return <BottomSheet visible title="Права владельца" presentation={width >= 768 ? 'dialog' : 'bottom'}
    dismissible={!save.isPending} onClose={onClose} footer={<View style={styles.buttons}>
      <Button title="Отмена" variant="secondary" size="md" disabled={save.isPending} onPress={onClose} />
      <Button title="Сохранить" size="md" loading={save.isPending} onPress={() => save.mutate()} />
    </View>}>
    <View>
      <Text style={[styles.note, styles.legend]} translate>Действия в заказах и на кассе</Text>
      {ownerOperations.map(([key, label], index) => <View key={key} style={[styles.switchRow, index > 0 && styles.divided]}>
        <Text style={styles.switchLabel} translate>{label}</Text>
        <Toggle checked={values[key]} disabled={save.isPending} accessibilityLabel={label}
          onChange={(checked) => setValues((current) => ({ ...current, [key]: checked }))} />
      </View>)}
      {save.error && <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text>}
    </View>
  </BottomSheet>;
}

function AccessRow<T extends string>({ label, hint, options, value, onChange }: {
  label: string; hint?: string; options: readonly { key: T; label: string }[];
  value: T | 'custom'; onChange: (key: T) => void;
}) {
  const wide = useWindowDimensions().width >= 640;
  return <View style={[styles.accessRow, wide && styles.accessRowWide]}>
    <View style={wide && styles.grow}>
      <Text style={styles.name} translate>{label}</Text>
      {hint ? <Text style={styles.hint} translate>{hint}</Text> : null}
    </View>
    <View style={[styles.segments, wide && styles.segmentsWide]} accessibilityRole="radiogroup">
      {options.map((option) => {
        const active = value === option.key;
        return <FastPressable key={option.key} accessibilityRole="radio" accessibilityState={{ checked: active }}
          onPress={() => onChange(option.key)} style={[styles.segment, active && styles.segmentActive]}>
          <Text style={[styles.segmentText, wide && styles.segmentTextWide, active && styles.segmentTextActive]} translate>{option.label}</Text>
        </FastPressable>;
      })}
    </View>
  </View>;
}

function Check({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return <FormCheckbox checked={checked} onChange={onChange} disabled={disabled} accessibilityLabel={label} gap={12} style={styles.check}>
    <Text style={styles.cell} translate>{label}</Text>
  </FormCheckbox>;
}

type ShiftStart = NonNullable<EmployeePermissions['workShiftStart']> | 'default';

/** How the position's employees start a shift, as radio buttons in the warehouse and menu cards. */
function ShiftStartChoice({ value, disabled, onChange }: { value: ShiftStart; disabled: boolean; onChange: (value: ShiftStart) => void }) {
  const settings = useAdminSettings();
  const common = !settings.data ? undefined : settings.data.workShiftApprovalRequired
    ? 'Сейчас там смену начинают с подтверждением.' : 'Сейчас там смену начинают сами, без подтверждения.';
  const options: { value: ShiftStart; label: string; note?: string }[] = [
    { value: 'default', label: 'Как в настройках заведения', note: common },
    { value: 'self', label: 'Начинает смену сам', note: 'Без подтверждения ответственного, даже если оно требуется остальным.' },
    { value: 'approval', label: 'Только с подтверждением', note: 'Смену подтверждает владелец или сотрудник с правом управления сменами.' },
  ];
  return <View accessibilityRole="radiogroup" accessibilityLabel="Начало смены" style={styles.shiftStartOptions}>
    {options.map((option) => {
      const checked = option.value === value;
      return <FastPressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label} accessibilityState={{ checked, disabled }}
        disabled={disabled} onPress={() => onChange(option.value)} style={styles.shiftStartOption}>
        <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
        <View style={styles.shiftStartText}>
          <Text style={styles.cell} translate>{option.label}</Text>
          {option.note ? <Text style={styles.hint} translate>{option.note}</Text> : null}
        </View>
      </FastPressable>;
    })}
  </View>;
}

/** A rate with its caption above; two or three in a row from 640 px. `hint` puts the «?» of a percent by the caption. */
function RateInput({ label, hint, caption = styles.cell, ...input }: { label: string; hint?: string; caption?: TextStyle } & Pick<TextInputProps, 'value' | 'onChangeText' | 'placeholder' | 'editable'>) {
  const wide = useWindowDimensions().width >= 640;
  return <View style={[styles.rate, wide && styles.grow]}>
    {hint && isCommission(hint) ? <CommissionLabel kind={hint} label={label} style={caption} /> : <Text style={caption} translate>{label}</Text>}
    <TextInput {...input} accessibilityLabel={label} keyboardType="decimal-pad" style={styles.input} placeholderTextColor={colors.textLight} />
  </View>;
}

function PositionEditor({ position, onClose }: { position: StaffPosition | null; onClose: () => void }) {
  const wide = useWindowDimensions().width >= 640;
  const [tab, setTab] = useState<EditorTab>('general');
  const [name, setName] = useState(position?.name ?? '');
  const [role, setRole] = useState<PositionRole>(position?.role ?? 'ADMIN');
  const [permissions, setPermissions] = useState(() => initialPermissions(position));
  const [rates, setRates] = useState(() => Object.fromEntries(RATES.map(([key]) =>
    [key, position?.salary?.[key] ? String(position.salary[key]) : ''])) as Record<keyof PositionSalary, string>);
  const tomorrow = financeDay(new Date(Date.now() + 86_400_000));
  // По умолчанию ставки начинаются завтра, но выбрать можно и сегодня.
  const today = financeDay(new Date());
  const scheduledDay = position?.salaryEffectiveDay && position.salaryEffectiveDay >= tomorrow ? position.salaryEffectiveDay : null;
  const [effectiveDay, setEffectiveDay] = useState(scheduledDay ?? tomorrow);
  const [dayValid, setDayValid] = useState(true);
  const initialCategoryRates = () => (position?.categoryRates ?? []).map(({ categoryId, personalPercent, shiftPercent }) => ({
    categoryId, personalPercent: String(personalPercent ?? ''), shiftPercent: String(shiftPercent ?? ''),
  }));
  const [categoryRates, setCategoryRates] = useState(initialCategoryRates);
  const categoryQuery = useCategories();
  const categories = categoryQuery.data ?? [];
  const [details, setDetails] = useState(false);
  const { save } = useStaffPositionMutations();
  const canChangeWorkspaces = !position?.fixedWorkspace;
  const adminEnabled = permissions.adminAccess === true;
  const terminalEnabled = permissions.terminalAccess === true;
  const production = role === 'KITCHEN' || role === 'BAR';
  const hasAccess = terminalEnabled || production || (adminEnabled && SECTIONS.some((key) => permissions.sections[key]));
  const tabs = TABS.filter(({ key }) => key === 'general' || (key === 'admin' && adminEnabled) || (key === 'terminal' && terminalEnabled));
  const parsedRates = RATES.map(([key]) => {
    const input = rates[key].trim().replace(',', '.');
    const amount = Number(input);
    const limit = key.endsWith('Percent') ? 100 : 9_999_999_999.99;
    return [key, (!input || /^\d+(\.\d{0,2})?$/.test(input)) && amount <= limit ? amount : null] as const;
  });
  const parsedCategories = categoryRates.map(({ categoryId, personalPercent, shiftPercent }) => ({
    categoryId, personalPercent: personalPercent.trim() ? parseMoney(personalPercent) : undefined,
    shiftPercent: shiftPercent.trim() ? parseMoney(shiftPercent) : undefined,
  }));
  const validSalary = parsedRates.every(([, amount]) => amount !== null) && parsedCategories.every((rate) => {
    const percentages = [rate.personalPercent, rate.shiftPercent].filter((value) => value !== undefined);
    return percentages.length > 0 && percentages.every((value) => value != null && value >= 0 && value <= 100);
  });
  const changesSalary = RATES.some(([key]) => rates[key] !== (position?.salary?.[key] ? String(position.salary[key]) : ''))
    || JSON.stringify(categoryRates) !== JSON.stringify(initialCategoryRates()) || effectiveDay !== (scheduledDay ?? tomorrow);
  const dirty = name !== (position?.name ?? '') || role !== (position?.role ?? 'ADMIN')
    || JSON.stringify(permissions) !== JSON.stringify(initialPermissions(position)) || changesSalary;

  const saving = React.useRef(false);
  const guarded = useGuardedEditorClose(dirty, onClose);
  const close = () => { if (!saving.current) guarded.close(); };

  function level(section: SectionKey): Level | 'custom' {
    if (!permissions.sections[section]) return 'none';
    const readOnly = !READ_ONLY_SECTION_KEYS.includes(section) || permissions.readOnlySections?.includes(section);
    const required = (SECTION_ACTIONS[section] ?? []).filter((action) => !readOnly || !SECTION_WRITE_ACTIONS[section]?.includes(action));
    return required.some((action) => !permissions.actions[action]) ? 'custom' : readOnly ? 'view' : 'full';
  }
  function changeLevel(section: SectionKey, value: Level) {
    setPermissions((current) => {
      const readOnly = value === 'view' && READ_ONLY_SECTION_KEYS.includes(section);
      const readOnlySections = (current.readOnlySections ?? []).filter((key) => key !== section);
      if (readOnly) readOnlySections.push(section);
      const actions = { ...current.actions };
      for (const action of SECTION_ACTIONS[section] ?? []) actions[action] = value !== 'none' && !(readOnly && SECTION_WRITE_ACTIONS[section]?.includes(action));
      return { ...current, actions, sections: { ...current.sections, [section]: value !== 'none' }, readOnlySections };
    });
  }
  function changeOffice(key: OfficeKey, value: Level) {
    setPermissions((current) => {
      const { office: before, ...rest } = current;
      const office = { ...before };
      if (value === 'none') delete office[key];
      else office[key] = value;
      return Object.keys(office).length ? { ...rest, office } : rest;
    });
  }
  function changeAction(key: ActionKey, checked: boolean) {
    setPermissions((current) => ({ ...current, actions: { ...current.actions, [key]: checked } }));
  }
  const individualActions = ACTION_KEYS.filter((action) => action !== 'editPermissions' && !TERMINAL_ACTIONS.includes(action)
    && !TILL_POWERS.some((power) => power === action)
    && !SECTIONS.some((section) => SECTION_ACTIONS[section]?.includes(action) && (!permissions.sections[section]
      || (permissions.readOnlySections?.includes(section) && SECTION_WRITE_ACTIONS[section]?.includes(action)))));
  const terminalRow = (key: ActionKey) => <AccessRow key={key}
    label={ACTION_LABELS[key]} hint={TERMINAL_NOTES[key]} options={ACTION_OPTIONS} value={permissions.actions[key] ? 'allowed' : 'denied'}
    onChange={(value) => changeAction(key, value === 'allowed')} />;
  const canSave = !!name.trim() && hasAccess && validSalary && (!changesSalary || (dayValid && effectiveDay >= today));

  async function submit(closeAfter = true): Promise<boolean> {
    if (!canSave || saving.current) return false;
    saving.current = true;
    try {
      // The office rights are always sent whole: a missing block would keep what the position had before.
      const office = adminEnabled || !terminalEnabled ? {} : permissions.office ?? {};
      const sent = { ...permissions, office, cashier: terminalEnabled && !adminEnabled && permissions.cashier === true,
        workShiftStart: permissions.workShiftStart ?? 'default' as const };
      await save.mutateAsync({ id: position?.id, name: name.trim(), role, permissions: sent, ...(changesSalary ? {
        salary: Object.fromEntries(parsedRates) as PositionSalary, salaryEffectiveDay: effectiveDay,
        categoryRates: parsedCategories.map(({ categoryId, personalPercent, shiftPercent }) =>
          ({ categoryId, personalPercent: personalPercent ?? undefined, shiftPercent: shiftPercent ?? undefined })),
      } : {}) });
      guarded.markSaved();
      if (closeAfter) onClose();
      return true;
    } catch {
      return false;
    } finally {
      saving.current = false;
    }
  }
  return <BottomSheet visible onClose={close} title={position ? 'Редактирование должности' : 'Добавление должности'}
    panelStyle={{ maxWidth: 832 }} dismissible={!save.isPending}
    headerContent={tabs.length > 1 ? <EditorTabsHeader title={position ? 'Редактирование должности' : 'Добавление должности'}
      label="Настройки должности" tabs={tabs} value={tab} onChange={setTab} onClose={close} disabled={save.isPending} /> : undefined}
    footer={<View style={styles.footer}>
      {save.error ? <Text style={styles.error}>{apiError(save.error)}</Text> : null}
      {!validSalary ? <Text style={styles.error} translate>Укажите ставки от 0 и проценты от 0 до 100.</Text> : null}
      {!hasAccess ? <Text style={styles.hint} translate>Разрешите хотя бы кассу, один раздел админ-панели или экран приготовления.</Text> : null}
      <View style={styles.buttons}>
        {position ? <Text style={[styles.hint, styles.employees]} translate>Сотрудников с этой должностью: {position.employees}</Text> : null}
        <Button title="Отмена" variant="secondary" size="md" disabled={save.isPending} onPress={close} />
        <Button title="Сохранить" size="md" disabled={!canSave} loading={save.isPending} onPress={() => void submit()} />
      </View>
    </View>}>
    <View>
      {tab === 'general' ? <View style={styles.general}>
        <DocumentField label="Название должности">
          <TextInput style={styles.input} accessibilityLabel="Название должности" editable={!save.isPending} value={name} onChangeText={setName}
            maxLength={80} placeholder="Например, управляющий" placeholderTextColor={colors.textLight} />
        </DocumentField>
        {canChangeWorkspaces ? <View>
          <Text style={styles.heading} translate>Рабочие места</Text>
          <Check label="Вход в админ-панель" checked={adminEnabled} disabled={save.isPending}
            onChange={(adminAccess) => setPermissions((current) => ({ ...current, adminAccess, cashier: adminAccess ? false : current.cashier }))} />
          <Check label="Открывать кассу и оформлять заказы гостей" checked={terminalEnabled} disabled={save.isPending}
            onChange={(terminalAccess) => setPermissions((current) => ({ ...current, terminalAccess }))} />
        </View> : null}
        {position?.fixedWorkspace === 'admin' ? <DocumentField label="Рабочее место">
          <Text style={[styles.cell, wide && styles.fixedWorkspace]} translate>Админ-панель</Text>
        </DocumentField> : null}
        <View style={[styles.field, styles.screenField]}>
          <Text style={styles.heading} translate>Экран приготовления</Text>
          <Select value={production ? role : 'ADMIN'} options={SCREENS} onChange={setRole} disabled={!!position || save.isPending} title="Экран приготовления" />
          <Text style={styles.hint} translate>Для повара или бармена. Конкретный цех выбирается в карточке сотрудника.</Text>
        </View>
        <View>
          <Text style={styles.heading} translate>Рабочие смены</Text>
          <Check label="Учитывать рабочие смены" checked={permissions.workShiftRequired !== false} disabled={save.isPending}
            onChange={(workShiftRequired) => setPermissions((current) => ({ ...current, workShiftRequired }))} />
          <Text style={styles.note} translate>Сотрудник начинает смену перед работой. Часы и смены попадают в табель и расчёт зарплаты.</Text>
          {permissions.workShiftRequired !== false ? <View style={styles.shiftStart}>
            <Text style={styles.name} translate>Начало смены</Text>
            <ShiftStartChoice value={permissions.workShiftStart ?? 'default'} disabled={save.isPending} onChange={(value) => setPermissions((current) => {
              const { workShiftStart: _previous, ...rest } = current;
              return value === 'default' ? rest : { ...rest, workShiftStart: value };
            })} />
          </View> : null}
        </View>
        <View style={styles.salary}>
          <Text style={styles.heading} translate>Расчёт зарплаты</Text>
          <Text style={styles.note} translate>Выберите один или несколько способов. Расчёт и выплата — в «Финансы → Зарплата».</Text>
          {[{ fields: MONEY_RATES, placeholder: '0' }, { fields: PERCENT_RATES, placeholder: '0%' }].map(({ fields, placeholder }) =>
            <View key={placeholder} style={[styles.rates, wide && styles.ratesWide]}>
              {fields.map(([key, label]) => <RateInput key={key} label={label} hint={key} placeholder={placeholder} value={rates[key]} editable={!save.isPending}
                onChangeText={(value) => setRates((current) => ({ ...current, [key]: value }))} />)}
            </View>)}
          {position?.salaryEffectiveDay ? <Text style={styles.hint} translate>
            Показанные ставки действуют с {position.salaryEffectiveDay.split('-').reverse().join('.')}.
          </Text> : null}
          <Text style={styles.name} translate>Проценты по категориям</Text>
          {categoryRates.map((row) => <View key={row.categoryId} style={[styles.categoryRate, wide && styles.categoryRateWide]}>
            <CategoryName name={categories.find(({ id }) => id === row.categoryId)?.name} wide={wide} />
            {COMMISSIONS.map(([key, label]) => <RateInput key={key} label={label} caption={styles.smallCaption} placeholder="Общий" value={row[key]}
              editable={!save.isPending} onChangeText={(value) => setCategoryRates((current) =>
                current.map((entry) => entry.categoryId === row.categoryId ? { ...entry, [key]: value } : entry))} />)}
            <Button title="Убрать" size="md" variant="secondary" disabled={save.isPending}
              onPress={() => setCategoryRates((current) => current.filter(({ categoryId }) => categoryId !== row.categoryId))} />
          </View>)}
          <AnchoredSelectScope>
            <Select title="Добавить категорию" placeholder="Добавить категорию" value="" disabled={!categoryQuery.isSuccess || save.isPending}
              options={categories.filter(({ id }) => !categoryRates.some(({ categoryId }) => categoryId === id))
                .map(({ id, name }) => ({ value: id, label: name, translate: false }))}
              onChange={(categoryId) => setCategoryRates((current) => [...current, { categoryId, personalPercent: '', shiftPercent: '' }])} />
          </AnchoredSelectScope>
          {categoryQuery.isError ? <View style={styles.retryRow}>
            <Text style={styles.error} accessibilityRole="alert" translate>Категории не загрузились.</Text>
            <FastPressable accessibilityRole="button" hitSlop={8} onPress={() => void categoryQuery.refetch()}>
              <Text style={[styles.error, styles.underline]} translate>Повторить</Text>
            </FastPressable>
          </View> : null}
          {categoryRates.length > 0 ? <Text style={styles.hint} translate>Пустое поле использует общий процент. Ноль исключает категорию из расчёта.</Text> : null}
          {changesSalary || scheduledDay ? <DocumentField label="Начало действия ставок">
            <DateField accessibilityLabel="Начало действия ставок" value={effectiveDay} onValidityChange={setDayValid}
              minimumDate={parseIsoDate(today) ?? undefined} onChangeText={setEffectiveDay} editable={!save.isPending} />
          </DocumentField> : null}
        </View>
      </View> : null}
      {tab === 'admin' && adminEnabled ? <>
        {SECTIONS.map((key) => {
          const selected = level(key);
          return <AccessRow key={key} label={SECTION_LABELS[key]} value={selected} options={READ_ONLY_SECTION_KEYS.includes(key) ? LEVELS : LEVELS.slice(0, 2)}
            hint={selected === 'custom' ? 'Индивидуальные ограничения' : undefined} onChange={(value) => changeLevel(key, value)} />;
        })}
        <View style={styles.detailsBlock}>
          <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details }} onPress={() => setDetails(!details)} style={styles.detailsToggle}>
            <Text style={styles.detailsSummary} translate>Отдельные действия и ограничения</Text>
          </FastPressable>
          {details ? <>
            <View style={wide && styles.checksWide}>
              {individualActions.map((key) => <View key={key} style={wide && styles.checkHalf}>
                <Check label={ACTION_LABELS[key]} disabled={save.isPending} checked={permissions.actions[key]} onChange={(checked) => changeAction(key, checked)} />
              </View>)}
            </View>
            <Text style={styles.hint} translate>Управление должностями и передача прав доступны владельцу.</Text>
          </> : null}
        </View>
      </> : null}
      {tab === 'terminal' && terminalEnabled ? <>
        {TERMINAL_ACTIONS.map(terminalRow)}
        <View style={styles.officeHead}>
          <Text style={styles.name} translate>Без администратора</Text>
          <Text style={styles.note} translate>Что сотрудник делает на кассе сам, не отправляя заявку. Каждое действие записывается в журнал.</Text>
        </View>
        {TILL_POWERS.map(terminalRow)}
        <View style={styles.officeHead}>
          <Text style={styles.name} translate>Разделы админ-панели в кассе</Text>
          <Text style={styles.note} translate>{adminEnabled
            ? 'У должности есть сама админ-панель: её разделы настраиваются на вкладке «Админ-панель».'
            : 'Кассир открывает их из меню «Функции» кассы. Доступ даётся только к выбранному здесь.'}</Text>
        </View>
        {adminEnabled ? null : OFFICE_KEYS.map((key) => <AccessRow key={key} label={OFFICE_LABELS[key]} hint={OFFICE_NOTES[key]}
          options={OFFICE_VIEW_ONLY.includes(key) ? LEVELS.slice(0, 2) : OFFICE_FULL_ONLY.includes(key) ? OFFICE_GRANT_LEVELS : LEVELS}
          value={permissions.office?.[key] ?? 'none'}
          onChange={(value) => changeOffice(key, value)} />)}
      </> : null}
    </View>
  </BottomSheet>;
}

function CategoryName({ name, wide }: { name?: string; wide: boolean }) {
  return <Text style={[styles.name, wide && styles.categoryName]} translate={!name}>{name ?? 'Архивная категория'}</Text>;
}

function DeletePosition({ position, positions, onClose }: { position: StaffPosition; positions: StaffPosition[]; onClose: () => void }) {
  const { remove } = useStaffPositionMutations();
  const [replacementPositionId, setReplacementPositionId] = useState('');
  const needsReplacement = position.employees > 0;
  return <BottomSheet modal={448} visible onClose={onClose} title="Удалить должность?" dismissible={!remove.isPending}
    footer={<View style={styles.buttons}>
      <Button title="Отмена" variant="secondary" size="md" disabled={remove.isPending} onPress={onClose} />
      <Button title="Удалить" variant="danger" size="md" disabled={needsReplacement && !replacementPositionId} loading={remove.isPending}
        onPress={() => remove.mutate({ id: position.id, replacementPositionId: replacementPositionId || undefined }, { onSuccess: onClose })} />
    </View>}>
    <Text style={styles.cell} translate>Должность «{position.name}» будет удалена.</Text>
    {needsReplacement && positions.length === 1 ? <Text style={[styles.cell, styles.replacement]} translate>
      Создайте другую должность, чтобы перевести сотрудников ({position.employees}).
    </Text> : needsReplacement ? <View style={[styles.field, styles.replacement]}>
      <Text style={styles.cell} translate>Выберите новую должность для сотрудников ({position.employees}). Они получат её права и ставки зарплаты.</Text>
      <Select title="Новая должность" placeholder="Выберите должность" value={replacementPositionId} onChange={setReplacementPositionId} disabled={remove.isPending}
        options={positions.filter(({ id }) => id !== position.id).map(({ id, name }) => ({ value: id, label: name, translate: false }))} />
    </View> : null}
    {remove.error ? <Text style={styles.error}>{apiError(remove.error)}</Text> : null}
  </BottomSheet>;
}

const styles = StyleSheet.create({
  // PWA .poster-register-surface: one white sheet with the filters, the heading and the rows.
  surface: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  field: { gap: spacing.sm },
  notice: { gap: spacing.sm, padding: spacing.lg, alignItems: 'flex-start' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  toolbarPhone: { padding: spacing.md },
  search: { width: 220 },
  searchPhone: { width: '100%' },
  reset: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.xs },
  resetText: { fontSize: 14, color: colors.primary },
  columns: { minHeight: 48 },
  columnText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  actionSpace: { width: 84 },
  roleName: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  roleDot: { width: 8, height: 8, borderRadius: 4 },
  nameColumn: { flex: 1.1, minWidth: 0 },
  access: { flex: 1.5, minWidth: 0 },
  count: { width: 100, textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { textAlign: 'center', paddingVertical: 36, fontSize: 14, color: colors.textMuted },
  general: { gap: spacing.xl },
  salary: { gap: spacing.md },
  screenField: { maxWidth: 512 },
  fixedWorkspace: { paddingTop: 10 },
  rates: { gap: spacing.md },
  ratesWide: { flexDirection: 'row' },
  rate: { gap: 4 },
  smallCaption: { fontSize: 12, color: colors.textPrimary },
  categoryRate: { padding: 12, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  categoryRateWide: { flexDirection: 'row', alignItems: 'flex-end' },
  categoryName: { flex: 1, minWidth: 0, alignSelf: 'center' },
  retryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  underline: { textDecorationLine: 'underline' },
  replacement: { marginTop: spacing.lg },
  cell: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  name: { fontSize: 14, color: colors.textPrimary, fontWeight: '500' },
  shiftStart: { marginTop: 12 },
  shiftStartOptions: { marginTop: 8, gap: 4 },
  shiftStartOption: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  shiftStartText: { flex: 1, minWidth: 0 },
  radio: { width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: 1, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  heading: { fontSize: 16, color: colors.textPrimary, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12 },
  note: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  legend: { marginBottom: spacing.sm },
  input: { minHeight: 42, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, backgroundColor: colors.white },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: 7,
    borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: 48 },
  grow: { flex: 1, minWidth: 0 },
  check: { minHeight: 40 },
  checksWide: { flexDirection: 'row', flexWrap: 'wrap' },
  checkHalf: { width: '50%', paddingRight: 24 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 48, paddingVertical: spacing.sm },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  switchLabel: { flex: 1, color: colors.textPrimary, fontSize: 14 },
  accessRow: { gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md },
  accessRowWide: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  segments: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: 12, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  segmentsWide: { width: 344 },
  segment: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingHorizontal: 6 },
  segmentActive: { backgroundColor: colors.primarySoft },
  segmentText: { color: colors.textSecondary, fontSize: 12, fontWeight: '500', textAlign: 'center' },
  segmentTextWide: { fontSize: 14 },
  segmentTextActive: { color: colors.primary },
  footer: { gap: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  employees: { marginRight: 'auto' },
  error: { color: colors.danger, fontSize: 14 },
  officeHead: { marginTop: 20, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border, gap: 4 },
  detailsBlock: { marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm, gap: spacing.xs },
  detailsToggle: { paddingVertical: spacing.sm },
  detailsSummary: { color: colors.primary, fontSize: 14, fontWeight: '500' },
});
