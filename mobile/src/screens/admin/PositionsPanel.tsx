import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { DateField } from '@/components/DateField';
import { Select, AnchoredSelectScope } from '@/components/Select';
import { Button, Loading, PillTabs, Toggle } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { financeDay, parseMoney } from '@/features/finance/format';
import { useCategories } from '@/services/api/waiter';
import { parseIsoDate } from '@/utils/calendarDate';
import { useAuth } from '@/store/auth';
import { ACTION_KEYS, ACTION_LABELS, getDefaultPermissionsByRole, OFFICE_KEYS, OFFICE_LABELS, OFFICE_VIEW_ONLY, READ_ONLY_SECTION_KEYS, resolvePermissions,
  SECTION_LABELS, SECTION_WRITE_ACTIONS } from '@/lib/permissions';
import { useStaffPositionMutations, useStaffPositions, type PositionRole, type PositionSalary, type StaffPosition } from '@/services/api/positions';
import { colors, spacing } from '@/theme';
import { WarehouseDirectorySearch, WarehouseDirectorySort } from './WarehouseDirectoryTable';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { POSITION_SECTIONS, positionAccessParts, SECTION_ACTIONS } from './position-permissions';
import type { ActionKey, EmployeePermissions, OfficeKey, OwnerOperations, Role, SectionKey } from '@/types';

const SECTIONS = POSITION_SECTIONS;
const TERMINAL_ACTIONS: ActionKey[] = ['acceptOrderPayments', 'printReceipts', 'requestReceiptPrints', 'createDeliveryOrders', 'viewAllOrders', 'financeCashShifts'];
const RATES = [
  ['hourly', 'За час, с'], ['perShift', 'За смену, с'], ['monthly', 'За месяц, с'],
  ['personalPercent', 'Процент от личных продаж'], ['shiftPercent', 'Процент от продаж за смену'],
] as const satisfies readonly [keyof PositionSalary, string][];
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
/** What each part of the register's back office gives, as the PWA explains it under the name. */
const OFFICE_NOTES: Partial<Record<OfficeKey, string>> = {
  cashShifts: 'История кассовых смен и их операции. Полный доступ — ещё и исправление операций и пересчёта.',
  transactions: 'Свои доходы и расходы в категориях, которые открыты должности в «Финансы → Категории». Отчёты и счета не видны.',
  supplies: 'Приход товара от поставщиков. Просмотр — только список поставок.',
  warehouse: 'Остатки, списания, перемещения, инвентаризации и техкарты. Утверждение и настройки склада остаются у администратора.',
  staff: 'Список сотрудников. Должности и права меняет только владелец.',
};
type Level = (typeof LEVELS)[number]['key'];
type EditorTab = (typeof TABS)[number]['key'];

function initialPermissions(position: StaffPosition | null): EmployeePermissions {
  if (position) {
    const current = resolvePermissions(position.role, position.permissions);
    if (!current.adminAccess && position.role === 'WAITER') {
      current.sections = { ...current.sections };
      for (const key of SECTIONS) current.sections[key] = false;
    }
    return current;
  }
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
  const wide = width >= 768;
  const editingPosition = editing?.id ? saved.find(({ id }) => id === editing.id) : undefined;
  return <View style={styles.group}>
    <WorkspaceHeaderCount count={positions.isSuccess ? rows.length : undefined} />
    <WorkspaceHeaderActions><Button title="Добавить" size="md" accessibilityLabel="Добавить должность"
      onPress={() => setEditing({})} /></WorkspaceHeaderActions>
    <AnchoredSelectScope>
      <View style={styles.toolbar}>
        <WarehouseDirectorySearch label="Поиск должностей" placeholder="Поиск..." value={search} onChange={setSearch} />
        <Select title="Фильтр должностей" options={[...ACCESS_FILTERS]} value={filter} onChange={setFilter} />
        {search || filter ? <Button title="Сбросить" size="md" variant="secondary" onPress={() => { setSearch(''); setFilter(''); }} /> : null}
      </View>
    </AnchoredSelectScope>
    {positions.isPending ? <Loading /> : positions.isError ? <View style={styles.field}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(positions.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void positions.refetch()} />
    </View> : <View style={styles.list}>
      <View style={[styles.item, styles.columns]}>
        <View style={styles.grow}><WarehouseDirectorySort name="Название должности" ascending={ascending}
          onToggle={() => setAscending((value) => !value)} /></View>
        {wide ? <><Text style={styles.access} translate>Права доступа</Text><Text style={styles.count} translate>Сотрудники</Text></> : null}
        <View style={styles.actionSpace} />
      </View>
      {rows.map(({ id, name, role, position }) => <View key={id} style={styles.item}>
        <View style={styles.grow}>
          <FastPressable disabled={!position} onPress={() => setEditing({ id })} style={styles.roleName}>
            <View style={[styles.roleDot, { backgroundColor: ROLE_DOTS[role] }]} />
            <Text style={styles.name} translate={!position}>{name}</Text>
          </FastPressable>
          {!wide ? <Text style={styles.hint}>{accessSummary(role, position?.permissions)}</Text> : null}
        </View>
        {wide ? <>
          <Text style={[styles.hint, styles.access]}>{accessSummary(role, position?.permissions)}</Text>
          <Text style={styles.count}>{position?.employees ?? '—'}</Text>
        </> : null}
        <View style={styles.actionSpace}>
          <FastPressable style={styles.icon} accessibilityRole="button"
            accessibilityLabel={position ? 'Редактировать должность ' + name : 'Редактировать права владельца'}
            onPress={() => position ? setEditing({ id }) : setEditingOwner(true)}>
            <PwaIcon name="pencil" color={colors.textMuted} size={16} />
          </FastPressable>
          {position ? <FastPressable style={styles.icon} accessibilityRole="button" accessibilityLabel={'Удалить должность ' + name}
            onPress={() => setDeleting(position)}>
            <PwaIcon name="trash" color={colors.textMuted} size={16} />
          </FastPressable> : null}
        </View>
      </View>)}
      {!rows.length ? <Text style={styles.empty} translate>Должности не найдены</Text> : null}
    </View>}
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
      <Button title="Отмена" variant="secondary" disabled={save.isPending} onPress={onClose} />
      <Button title="Сохранить" loading={save.isPending} onPress={() => save.mutate()} />
    </View>}>
    <View style={styles.field}>
      <Text style={styles.hint} translate>Действия в заказах и на кассе</Text>
      {ownerOperations.map(([key, label]) => <PermissionToggle key={key} label={label} checked={values[key]}
        disabled={save.isPending} onChange={(checked) => setValues((current) => ({ ...current, [key]: checked }))} />)}
      {save.error && <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text>}
    </View>
  </BottomSheet>;
}

function AccessRow<T extends string>({ label, hint, options, value, onChange }: {
  label: string; hint?: string; options: readonly { key: T; label: string }[];
  value: T | 'custom'; onChange: (key: T) => void;
}) {
  return <View style={styles.accessRow}>
    <Text style={styles.name} translate>{label}</Text>
    {hint ? <Text style={styles.hint} translate>{hint}</Text> : null}
    <View style={styles.segments} accessibilityRole="radiogroup">
      {options.map((option) => {
        const active = value === option.key;
        return <FastPressable key={option.key} accessibilityRole="radio" accessibilityState={{ checked: active }}
          onPress={() => onChange(option.key)} style={[styles.segment, active && styles.segmentActive]}>
          <Text style={[styles.segmentText, active && styles.segmentTextActive]} translate>{option.label}</Text>
        </FastPressable>;
      })}
    </View>
  </View>;
}

function PermissionToggle({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return <View style={styles.switchRow}>
    <Text style={styles.switchLabel} translate>{label}</Text>
    <Toggle checked={checked} onChange={onChange} disabled={disabled} accessibilityLabel={label} />
  </View>;
}

function PositionEditor({ position, onClose }: { position: StaffPosition | null; onClose: () => void }) {
  const [tab, setTab] = useState<EditorTab>('general');
  const [name, setName] = useState(position?.name ?? '');
  const [role, setRole] = useState<PositionRole>(position?.role ?? 'ADMIN');
  const [permissions, setPermissions] = useState(() => initialPermissions(position));
  const [rates, setRates] = useState(() => Object.fromEntries(RATES.map(([key]) =>
    [key, position?.salary?.[key] ? String(position.salary[key]) : ''])) as Record<keyof PositionSalary, string>);
  const tomorrow = financeDay(new Date(Date.now() + 86_400_000));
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
    && !SECTIONS.some((section) => SECTION_ACTIONS[section]?.includes(action) && (!permissions.sections[section]
      || (permissions.readOnlySections?.includes(section) && SECTION_WRITE_ACTIONS[section]?.includes(action)))));
  const canSave = !!name.trim() && hasAccess && validSalary && (!changesSalary || (dayValid && effectiveDay >= tomorrow));

  async function submit(closeAfter = true): Promise<boolean> {
    if (!canSave || saving.current) return false;
    saving.current = true;
    try {
      // The office rights are always sent whole: a missing block would keep what the position had before.
      const office = adminEnabled || !terminalEnabled ? {} : permissions.office ?? {};
      const sent = { ...permissions, office, cashier: terminalEnabled && !adminEnabled && permissions.cashier === true };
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
    footer={<View style={styles.footer}>
      {save.error ? <Text style={styles.error}>{apiError(save.error)}</Text> : null}
      {!validSalary ? <Text style={styles.error} translate>Укажите ставки от 0 и проценты от 0 до 100.</Text> : null}
      {!hasAccess ? <Text style={styles.hint} translate>Разрешите хотя бы кассу, один раздел админ-панели или экран приготовления.</Text> : null}
      {position ? <Text style={styles.hint} translate>Сотрудников с этой должностью: {position.employees}</Text> : null}
      <View style={styles.buttons}>
        <Button title="Отмена" variant="secondary" disabled={save.isPending} onPress={close} />
        <Button title="Сохранить" disabled={!canSave} loading={save.isPending} onPress={() => void submit()} />
      </View>
    </View>}>
    <View style={styles.group}>
      {tabs.length > 1 ? <View accessibilityRole="tablist" accessibilityLabel="Настройки должности">
        <PillTabs items={tabs} value={tab} onChange={setTab} />
      </View> : null}
      {tab === 'general' ? <>
        <View style={styles.field}>
          <Text style={styles.name} translate>Название должности</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} maxLength={80} placeholder="Например, управляющий" placeholderTextColor={colors.textLight} />
        </View>
        {canChangeWorkspaces ? <View style={styles.field}>
          <Text style={styles.heading} translate>Рабочие места</Text>
          <PermissionToggle label="Вход в админ-панель" checked={adminEnabled}
            onChange={(adminAccess) => setPermissions((current) => ({ ...current, adminAccess, cashier: adminAccess ? false : current.cashier }))} />
          <PermissionToggle label="Открывать кассу и оформлять заказы гостей" checked={terminalEnabled}
            onChange={(terminalAccess) => setPermissions((current) => ({ ...current, terminalAccess }))} />
        </View> : null}
        {terminalEnabled && !adminEnabled ? <View style={styles.field}>
          <Text style={styles.heading} translate>Кассир</Text>
          <PermissionToggle label="Должность кассира" checked={permissions.cashier === true} disabled={save.isPending}
            onChange={(cashier) => setPermissions((current) => ({ ...current, cashier }))} />
          <Text style={styles.hint} translate>Только кассиры видны на экране блокировки кассы и открывают её своим ПИН-кодом. ПИН-код задаётся в карточке сотрудника. У должности с входом в админ-панель этой отметки нет.</Text>
        </View> : null}
        {position?.fixedWorkspace === 'admin' ? <View style={styles.field}>
          <Text style={styles.heading} translate>Рабочее место</Text>
          <Text style={styles.name} translate>Админ-панель</Text>
        </View> : null}
        <View style={styles.field}>
          <Text style={styles.heading} translate>Экран приготовления</Text>
          <Select value={production ? role : 'ADMIN'} options={SCREENS} onChange={setRole} disabled={!!position} title="Экран приготовления" />
          <Text style={styles.hint} translate>Для повара или бармена. Конкретный цех выбирается в карточке сотрудника.</Text>
        </View>
        <View style={styles.field}>
          <Text style={styles.heading} translate>Рабочие смены</Text>
          <PermissionToggle label="Учитывать рабочие смены" checked={permissions.workShiftRequired !== false} onChange={(workShiftRequired) => setPermissions({ ...permissions, workShiftRequired })} />
          <Text style={styles.hint} translate>Сотрудник начинает смену перед работой. Часы и смены попадают в табель и расчёт зарплаты.</Text>
        </View>
        <View style={styles.field}>
          <Text style={styles.heading} translate>Расчёт зарплаты</Text>
          <Text style={styles.hint} translate>Выберите один или несколько способов. Расчёт и выплата — в «Финансы → Зарплата».</Text>
          {RATES.map(([key, label]) => <View key={key} style={styles.switchRow}>
            <Text style={styles.switchLabel} translate>{label}</Text>
            <TextInput style={[styles.input, styles.rate]} accessibilityLabel={label} keyboardType="decimal-pad"
              value={rates[key]} onChangeText={(value) => setRates((current) => ({ ...current, [key]: value }))} placeholder="0" placeholderTextColor={colors.textLight} />
          </View>)}
          {position?.salaryEffectiveDay ? <Text style={styles.hint} translate>
            Показанные ставки действуют с {position.salaryEffectiveDay.split('-').reverse().join('.')}.
          </Text> : null}
          <Text style={styles.name} translate>Проценты по категориям</Text>
          {categoryRates.map((row) => <View key={row.categoryId} style={styles.categoryRate}>
            <Text style={styles.name}>{categories.find(({ id }) => id === row.categoryId)?.name ?? 'Архивная категория'}</Text>
            {(['personalPercent', 'shiftPercent'] as const).map((key) => <View key={key} style={styles.switchRow}>
              <Text style={styles.switchLabel} translate>{key === 'personalPercent' ? 'Личный процент' : 'Процент за смену'}</Text>
              <TextInput style={[styles.input, styles.rate]} keyboardType="decimal-pad" placeholder="Общий"
                accessibilityLabel={key === 'personalPercent' ? 'Личный процент' : 'Процент за смену'} value={row[key]}
                editable={!save.isPending} onChangeText={(value) => setCategoryRates((current) =>
                  current.map((entry) => entry.categoryId === row.categoryId ? { ...entry, [key]: value } : entry))} />
            </View>)}
            <Button title="Убрать" size="md" variant="secondary" disabled={save.isPending}
              onPress={() => setCategoryRates((current) => current.filter(({ categoryId }) => categoryId !== row.categoryId))} />
          </View>)}
          <AnchoredSelectScope>
            <Select title="Добавить категорию" placeholder="Добавить категорию" value="" disabled={!categoryQuery.isSuccess || save.isPending}
              options={categories.filter(({ id }) => !categoryRates.some(({ categoryId }) => categoryId === id))
                .map(({ id, name }) => ({ value: id, label: name, translate: false }))}
              onChange={(categoryId) => setCategoryRates((current) => [...current, { categoryId, personalPercent: '', shiftPercent: '' }])} />
          </AnchoredSelectScope>
          {categoryQuery.isError ? <View style={styles.field}>
            <Text style={styles.error} accessibilityRole="alert" translate>Категории не загрузились.</Text>
            <Button title="Повторить" variant="secondary" size="md" onPress={() => void categoryQuery.refetch()} />
          </View> : null}
          {categoryRates.length > 0 ? <Text style={styles.hint} translate>Пустое поле использует общий процент. Ноль исключает категорию из расчёта.</Text> : null}
          {changesSalary || scheduledDay ? <DateField label="Начало действия ставок" value={effectiveDay} onValidityChange={setDayValid}
            minimumDate={parseIsoDate(tomorrow) ?? undefined} onChangeText={setEffectiveDay} editable={!save.isPending} /> : null}
        </View>
      </> : null}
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
            {individualActions.map((key) => <PermissionToggle key={key} label={ACTION_LABELS[key]} disabled={save.isPending}
              checked={permissions.actions[key]} onChange={(checked) => changeAction(key, checked)} />)}
            <Text style={styles.hint} translate>Управление должностями и передача прав доступны владельцу.</Text>
          </> : null}
        </View>
      </> : null}
      {tab === 'terminal' && terminalEnabled ? <>
        {TERMINAL_ACTIONS.map((key) => <AccessRow key={key}
          label={ACTION_LABELS[key]} options={ACTION_OPTIONS} value={permissions.actions[key] ? 'allowed' : 'denied'}
          onChange={(value) => changeAction(key, value === 'allowed')} />)}
        <View style={styles.officeHead}>
          <Text style={styles.heading} translate>Разделы админ-панели в кассе</Text>
          <Text style={styles.hint} translate>{adminEnabled
            ? 'У должности есть сама админ-панель: её разделы настраиваются на вкладке «Админ-панель».'
            : 'Кассир открывает их из меню «Функции» кассы. Доступ даётся только к выбранному здесь.'}</Text>
        </View>
        {adminEnabled ? null : OFFICE_KEYS.map((key) => <AccessRow key={key} label={OFFICE_LABELS[key]} hint={OFFICE_NOTES[key]}
          options={OFFICE_VIEW_ONLY.includes(key) ? LEVELS.slice(0, 2) : LEVELS} value={permissions.office?.[key] ?? 'none'}
          onChange={(value) => changeOffice(key, value)} />)}
      </> : null}
    </View>
  </BottomSheet>;
}

function DeletePosition({ position, positions, onClose }: { position: StaffPosition; positions: StaffPosition[]; onClose: () => void }) {
  const { remove } = useStaffPositionMutations();
  const [replacementPositionId, setReplacementPositionId] = useState('');
  const needsReplacement = position.employees > 0;
  return <BottomSheet modal={448} visible onClose={onClose} title="Удалить должность?" dismissible={!remove.isPending}
    footer={<View style={styles.buttons}>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={onClose} />
      <Button title="Удалить" variant="danger" disabled={needsReplacement && !replacementPositionId} loading={remove.isPending}
        onPress={() => remove.mutate({ id: position.id, replacementPositionId: replacementPositionId || undefined }, { onSuccess: onClose })} />
    </View>}>
    <Text style={styles.hint} translate>Должность «{position.name}» будет удалена.</Text>
    {needsReplacement && positions.length === 1 ? <Text style={styles.hint} translate>
      Создайте другую должность, чтобы перевести сотрудников ({position.employees}).
    </Text> : needsReplacement ? <View style={styles.field}>
      <Text style={styles.hint} translate>Выберите новую должность для сотрудников ({position.employees}). Они получат её права и ставки зарплаты.</Text>
      <Select title="Новая должность" placeholder="Выберите должность" value={replacementPositionId} onChange={setReplacementPositionId}
        options={positions.filter(({ id }) => id !== position.id).map(({ id, name }) => ({ value: id, label: name, translate: false }))} />
    </View> : null}
    {remove.error ? <Text style={styles.error}>{apiError(remove.error)}</Text> : null}
  </BottomSheet>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  field: { gap: spacing.sm },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  columns: { backgroundColor: colors.background, minHeight: 42 },
  actionSpace: { width: 80, justifyContent: 'flex-end', flexDirection: 'row' },
  roleName: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  roleDot: { width: 8, height: 8, borderRadius: 4 },
  access: { flex: 1, color: colors.textSecondary, fontSize: 13 },
  count: { width: 100, textAlign: 'right', color: colors.textSecondary, fontSize: 13 },
  empty: { textAlign: 'center', paddingVertical: 32, color: colors.textMuted },
  categoryRate: { padding: 12, gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  name: { fontSize: 14, color: colors.textPrimary, fontWeight: '600' },
  heading: { fontSize: 16, color: colors.textPrimary, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 13 },
  input: { minHeight: 42, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, backgroundColor: colors.white },
  rate: { width: 108, textAlign: 'right' },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.white, paddingHorizontal: spacing.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, minHeight: 60 },
  grow: { flex: 1, minWidth: 0, paddingVertical: spacing.sm, gap: 4 },
  icon: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 42 },
  switchLabel: { flex: 1, color: colors.textPrimary, fontSize: 14 },
  accessRow: { gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingBottom: spacing.md },
  segments: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: 10, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 7, paddingHorizontal: 4 },
  segmentActive: { backgroundColor: colors.primarySoft },
  segmentText: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  segmentTextActive: { color: colors.primary, fontWeight: '600' },
  footer: { gap: spacing.sm },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  error: { color: colors.danger, fontSize: 13 },
  officeHead: { marginTop: spacing.sm, gap: 4 },
  detailsBlock: { marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm, gap: spacing.xs },
  detailsToggle: { paddingVertical: spacing.sm },
  detailsSummary: { color: colors.primary, fontSize: 14, fontWeight: '500' },
});
