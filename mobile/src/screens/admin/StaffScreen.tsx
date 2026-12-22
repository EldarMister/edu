import { REPORT_PERIODS, ReportPeriodFilter, reportPeriodRange } from './ReportPeriodFilter';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { ActivityIndicator, View } from '@/components/themed';
import React, { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, type ViewInstance as NativeView } from 'react-native';
// The package root registers all 19 icon fonts (~3.9 MB in the bundle); this file needs one.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { DateField } from '@/components/DateField';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button, Field as InputField, Loading } from '@/components/ui';
import { ACCOUNT_PHONE_ERROR, isAccountPhone, PhoneInput } from '@/components/PhoneInput';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { colors, fontSize, radius, spacing } from '@/theme';
import { RecordMetric, useRecordCards } from './RecordCards';
import { useRoom } from './reportSurface';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { usePrepStations } from '@/services/api/prepStations';
import { useSocketEvent } from '@/services/socket';
import { displayOrderNumber, money } from '@/utils/format';
import { financeDateTime, financeDay, financeLocalTime } from '@/features/finance/format';
import { useFinanceAccess } from '@/features/finance/api';
import { openPayrollEmployee } from '@/features/finance/Payroll';
import {
  useReportEmployees,
  useShiftHistory,
  useShiftHistoryActions,
  useShiftReport,
  useStaff,
  useStaffMutations,
  type ShiftHistoryChange,
  type ShiftHistoryFilters,
  type ShiftHistoryResponse,
  type ShiftHistoryRow,
  type ShiftReportCategory,
  type ShiftReportRow,
  type StaffMember,
} from '@/services/api/admin';
import type { Role } from '@/types';
import { usePermissions } from '@/hooks/usePermissions';
import { CASHIER_ACTIONS } from '@/lib/permissions';
import { useAuth } from '@/store/auth';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { WarehouseDirectorySearch } from './WarehouseDirectoryTable';
import { EmployeeSalarySheet } from './EmployeeSalarySheet';
import { useAssignableStaffPositions } from '@/services/api/positions';
import { positionAccessParts } from './position-permissions';
import { WaiterOrdersReport } from './WaiterOrdersReport';
import { shareCsv } from './print';
import { ShiftDateTimeField } from './ShiftDateTimeField';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useT } from '@/lib/i18n';
import { ColumnCheckbox, ColumnMenu } from './ColumnPopover';
import { DocumentField } from './DocumentField';
import { RowActionButton, RowActionsMenu } from './RowActions';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceTabs } from './WorkspaceTabs';
import { durationLabel, shiftLabel, shiftStatusLabel, shiftTimeIso, staffDate as dateDMY, staffTime as timeHM } from './staff-format';

const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Владелец',
  ADMIN: 'Администратор',
  WAITER: 'Официант',
  KITCHEN: 'Кухня',
  BAR: 'Бар',
};

type StaffTab = 'current' | 'history' | 'waiter';
type StaffStatus = '' | 'active' | 'inactive';
const STATUS_OPTIONS: { value: StaffStatus; label: string }[] = [
  { value: '', label: 'Все сотрудники' },
  { value: 'active', label: 'Активные' },
  { value: 'inactive', label: 'Неактивные' },
];
const positionKey = (member: StaffMember) => member.positionId ?? member.role;

const HISTORY_PERIOD_OPTIONS = REPORT_PERIODS.filter(({ value }) => value === 'today' || value === 'week' || value === 'month');
const HISTORY_ROLE_OPTIONS: { value: Role | ''; label: string }[] = [
  { value: '', label: 'Все роли' },
  { value: 'WAITER', label: 'Официант' },
  { value: 'BAR', label: 'Бар' },
  { value: 'KITCHEN', label: 'Кухня' },
  { value: 'ADMIN', label: 'Администратор' },
];

const toDateTimeLocal = (iso: string | null | undefined) => iso ? financeLocalTime(new Date(iso)) : '';

/** Персонал — порт PWA StaffPage: «Сотрудники» (справочник + отчёт по смене за дату) и «Отчет официанта». */
export function StaffScreen({ initialTab = 'current' }: {
  initialTab?: StaffTab;
  /** Kept for callers; the PWA staff view no longer links cash handover from here. */
  onOpenCashHandover?: (date: string, employeeId: string) => void;
} = {}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const { stations } = usePrepStations();
  const stationNames = useMemo(() => new Map(stations.map(({ id, name, isBuiltIn }) => [id, isBuiltIn ? t(name) : name])), [stations, t]);
  const [date, setDate] = useState(financeDay());
  const [tab, setTab] = useState<StaffTab>(initialTab === 'history' ? 'current' : initialTab);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState('');
  const [status, setStatus] = useState<StaffStatus>('');
  const [deleting, setDeleting] = useState<{ id: string; name: string; play?: () => void } | null>(null);
  const [deleteName, setDeleteName] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useColumnPreference<'shift' | 'turnover'>('staff-directory', []);
  const showShift = !hiddenColumns.includes('shift');
  const showTurnover = !hiddenColumns.includes('turnover');
  const particles = useDeletionParticles();
  const currentUserId = useAuth((state) => state.user?.id);
  const { isOwner, canAction } = usePermissions();
  const mayManageStaff = isOwner || canAction('manageStaff');
  const canEditMember = (member: StaffMember) => mayManageStaff && (member.canManage ?? isOwner);

  const client = useQueryClient();
  const refreshShifts = () => {
    void client.invalidateQueries({ queryKey: ['admin', 'staff', 'list'] });
    void client.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-report'] });
  };
  useSocketEvent('waiter:shift_started', refreshShifts, [client]);
  useSocketEvent('waiter:shift_ended', refreshShifts, [client]);
  useSocketEvent('waiter:shift_updated', refreshShifts, [client]);

  const reportQ = useShiftReport(date, tab === 'current');
  const staffQ = useStaff('', '');
  const reportEmployees = useReportEmployees(tab === 'waiter');
  const { remove } = useStaffMutations();
  const push = useNotifications((s) => s.push);
  const memberById = useMemo(() => new Map((staffQ.data ?? []).map((member) => [member.id, member])), [staffQ.data]);
  const reportById = useMemo(() => new Map((reportQ.data ?? []).map((row) => [row.waiterId, row])), [reportQ.data]);
  const positionName = (member: StaffMember | undefined, role: Role) => member?.positionName
    ?? stationNames.get(member?.prepStation ?? (role === 'KITCHEN' ? 'kitchen' : role === 'BAR' ? 'bar' : ''))
    ?? t(ROLE_LABEL[role]);
  const positions = useMemo(() => {
    const options = new Map((staffQ.data ?? []).map((member) => [positionKey(member), member.positionName ?? t(ROLE_LABEL[member.role])]));
    return [{ value: '', label: 'Все должности' }, ...Array.from(options, ([value, label]) => ({ value, label, translate: false }))];
  }, [staffQ.data, t]);
  const query = search.trim().toLocaleLowerCase('ru');
  const phoneQuery = query.replace(/[^\d]/g, '');
  const looksLikePhone = !!phoneQuery && /^[+\d ()-]+$/.test(query);
  // PWA: the directory lists every employee; the shift report adds the selected day's shift and turnover.
  const rows = (staffQ.data?.map(({ id, name, role }) => ({ id, name, role }))
    ?? (reportQ.data ?? []).map(({ waiterId, name, role }) => ({ id: waiterId, name, role })))
    .filter(({ id, name }) => {
      const member = memberById.get(id);
      return (!position || (!!member && positionKey(member) === position))
        && (!status || member?.isActive === (status === 'active'))
        && (!query || name.toLocaleLowerCase('ru').includes(query)
          || !!member?.login?.toLocaleLowerCase('ru').includes(query)
          || (looksLikePhone && (member?.phone ?? '').replace(/[^\d]/g, '').includes(phoneQuery)));
    })
    .sort((a, b) => Number(b.role === 'WAITER') - Number(a.role === 'WAITER') || a.name.localeCompare(b.name, 'ru'));
  const columns = [{ key: 'chevron', label: '', width: 36 }, { key: 'name', label: 'Сотрудник / Должность', width: STAFF_WIDTHS.name },
    ...(showShift ? [{ key: 'shift', label: 'Смена', width: STAFF_WIDTHS.shift }] : []),
    ...(showTurnover ? [{ key: 'turnover', label: 'Оборот', width: STAFF_WIDTHS.turnover, right: true }] : []),
    { key: 'actions', label: 'Действия', width: 96, right: true }];
  const { room: tableRoom, onLayout: onTableLayout } = useRoom();
  // The spare room goes to the texts, as in the browser's table; a hidden column leaves its share to the name.
  const spare = Math.max(0, tableRoom - 2 - columns.reduce((total, column) => total + column.width, 0));
  const staffWidths = { shift: STAFF_WIDTHS.shift + Math.floor(spare * 0.35), turnover: STAFF_WIDTHS.turnover + Math.floor(spare * 0.15), name: 0 };
  staffWidths.name = STAFF_WIDTHS.name + spare - (showShift ? staffWidths.shift - STAFF_WIDTHS.shift : 0) - (showTurnover ? staffWidths.turnover - STAFF_WIDTHS.turnover : 0);
  const widthOf = ({ key, width: fixed }: { key: string; width: number }) => key in staffWidths ? staffWidths[key as keyof typeof staffWidths] : fixed;
  const tableWidth = columns.reduce((total, column) => total + widthOf(column), 0);
  // Phones: every employee is a block — the name on top, the shift and the turnover under it.
  const cards = useRecordCards();
  const editorMember = editor?.id ? memberById.get(editor.id) : undefined;
  const openLabel = t('в смене');

  const exportReport = async () => {
    setExporting(true);
    try {
      await shareCsv(`shift-report-${date}`, [
        ['Сотрудник', 'Должность', 'Смена', 'Оборот'],
        ...rows.map(({ id, name, role }) => {
          const row = reportById.get(id);
          return [name, positionName(memberById.get(id), role), row ? shiftLabel(row, openLabel) : '—', row?.isWaiter ? row.turnover : '—'];
        }),
      ]);
    } catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
    finally { setExporting(false); }
  };

  async function confirmDelete() {
    if (!deleting || !mayManageStaff || remove.isPending || deleteName.trim() !== deleting.name.trim()) return;
    try {
      await remove.mutateAsync(deleting.id);
      deleting.play?.();
      setDeleting(null);
      push({ message: 'Сотрудник удалён', type: 'danger', at: new Date().toISOString() });
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }
  }

  function renderStaffEditor() {
    if (!editor) return null;
    const close = () => setEditor(null);
    if (!mayManageStaff || (editorMember && !canEditMember(editorMember))) {
      return <StaffEditorNotice onClose={close}><Text accessibilityRole="alert" style={styles.noticeText} translate>Недостаточно прав для редактирования.</Text></StaffEditorNotice>;
    }
    if (editor.id && !editorMember) {
      return <StaffEditorNotice onClose={close}>{staffQ.isPending ? <Loading />
        : <Text accessibilityRole="alert" style={styles.noticeText} translate={!staffQ.isError}>
          {staffQ.isError ? apiError(staffQ.error) : 'Сотрудник не найден.'}
        </Text>}</StaffEditorNotice>;
    }
    return <StaffEditor key={editor.id ?? 'new'} member={editorMember ?? null} onClose={close} />;
  }

  return (
    <View style={styles.particleFrame}>
      {tab === 'current' ? <>
        <WorkspaceHeaderCount count={staffQ.data || reportQ.data ? rows.length : undefined} />
        <WorkspaceHeaderActions>
          <ColumnMenu onReset={() => setHiddenColumns([])}>
            <ColumnCheckbox checked disabled onChange={() => undefined}>Сотрудник / Должность</ColumnCheckbox>
            {([{ key: 'shift', label: 'Смена' }, { key: 'turnover', label: 'Оборот' }] as const).map(({ key, label }) =>
              <ColumnCheckbox key={key} checked={!hiddenColumns.includes(key)}
                onChange={(checked) => setHiddenColumns(checked ? hiddenColumns.filter((value) => value !== key) : [...hiddenColumns, key])}>
                {label}
              </ColumnCheckbox>)}
            <ColumnCheckbox checked disabled onChange={() => undefined}>Действия</ColumnCheckbox>
          </ColumnMenu>
          <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт"
            disabled={!reportQ.data || !rows.length || exporting} onPress={() => void exportReport()} />
          {mayManageStaff ? <Button title={t('Добавить сотрудника')} icon="plus" size="md" onPress={() => setEditor({})} /> : null}
        </WorkspaceHeaderActions>
      </> : null}
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {tab === 'current' ? <AnchoredSelectScope>
          <View style={styles.staffToolbar}>
            <View style={styles.staffFilters}>
              <View style={styles.searchField}>
                <WarehouseDirectorySearch label="Поиск сотрудников" placeholder="Поиск сотрудников" value={search} onChange={setSearch} />
              </View>
              <Select value={position} options={positions} onChange={setPosition} title="Должность" placeholder="Должность" searchable style={styles.filterField} />
              <Select value={status} options={STATUS_OPTIONS} onChange={setStatus} title="Статус сотрудника" placeholder="Статус" style={styles.filterField} />
            </View>
            <View style={styles.staffToolbarActions}>
              <Text style={styles.toolbarLabel} translate>Дата смены:</Text>
              <View style={{ width: 152 }}><DateField style={{ height: 36 }} value={date} onChangeText={setDate} maximumDate={new Date()} accessibilityLabel="Дата смены" /></View>
              <Button title="Обновить" icon="rotateCcw" size="md" style={styles.toolbarButton} variant="secondary"
                loading={reportQ.isFetching || staffQ.isFetching} onPress={() => { void reportQ.refetch(); void staffQ.refetch(); }} />
            </View>
          </View>
        </AnchoredSelectScope> : null}

        <WorkspaceTabs label="Разделы сотрудников" value={tab} onChange={setTab}
          items={[{ key: 'current', label: 'Сотрудники' }, { key: 'waiter', label: 'Отчет официанта' }]} />

        {tab === 'waiter' ? <WaiterOrdersReport staff={reportEmployees.data ?? staffQ.data ?? []} staffLoading={reportEmployees.isLoading && staffQ.isLoading} /> : (
          <View style={styles.staffTableCard} onLayout={onTableLayout}>
            {staffQ.isError ? <Text style={styles.tableError} accessibilityRole="alert">{t('Список сотрудников не обновился.')} {apiError(staffQ.error)}</Text> : null}
            {reportQ.isError ? <Text style={styles.tableError} accessibilityRole="alert">{t('Отчёт по смене не загрузился.')} {apiError(reportQ.error)}</Text> : null}
            {!staffQ.data && !reportQ.data && (staffQ.isLoading || reportQ.isLoading) ? <AdminLoadingSkeleton />
              : rows.length === 0 ? <Text style={styles.empty} translate>Сотрудники не найдены</Text>
              : <SheetScrollView horizontal={!cards} scrollEnabled={!cards} showsHorizontalScrollIndicator><View style={cards ? styles.staffCards : { width: tableWidth }}>
                {cards ? null : <View style={styles.staffTableHead}>{columns.map((column) => <Text key={column.key}
                  style={[styles.staffTableHeading, { width: widthOf(column),
                    textAlign: column.right ? 'right' : 'left' }]} translate>{column.label}</Text>)}</View>}
                {rows.map(({ id, name, role }) => {
                  const member = memberById.get(id);
                  const report = reportById.get(id);
                  const canEdit = !!member && canEditMember(member);
                  return <ShiftRow key={id} rowRef={(view) => particles.register(id, view)} name={name}
                    widths={staffWidths}
                    card={cards} report={report} positionName={positionName(member, role)} inactive={member?.isActive === false}
                    showShift={showShift} showTurnover={showTurnover} openLabel={openLabel}
                    open={expanded === id} onToggle={() => setExpanded((current) => (current === id ? null : id))}
                    onEdit={canEdit ? () => setEditor({ id }) : undefined}
                    onDelete={canEdit && id !== currentUserId ? () => { setDeleteName(''); setDeleting({ id, name, play: particles.capture(id) }); } : undefined} />;
                })}
              </View></SheetScrollView>}
          </View>
        )}
      </SheetScrollView>

      {deleting && (
        <BottomSheet visible title="Удалить сотрудника" presentation={width >= 768 ? 'dialog' : 'bottom'}
          dismissible={!remove.isPending} onClose={() => setDeleting(null)}
          footer={<View style={styles.deleteActions}>
            <Button title="Отмена" variant="secondary" style={{ flex: 1 }} onPress={() => setDeleting(null)} disabled={remove.isPending} />
            <Button title="Удалить" variant="danger" style={{ flex: 1 }} onPress={() => void confirmDelete()} loading={remove.isPending}
              disabled={!mayManageStaff || deleteName.trim() !== deleting.name.trim()} />
          </View>}
        >
          <View style={{ gap: spacing.md }}>
            <Text style={styles.deleteText}>{t('Удалить сотрудника')} «{deleting.name}»?</Text>
            <Text style={styles.muted} translate>Сотрудник исчезнет из списка. История смен, заказов и расчётов сохранится. Открытые смены и заказы нужно предварительно закрыть.</Text>
            <Text style={styles.fieldLabel} translate>Введите имя сотрудника для подтверждения</Text>
            <TextInput accessibilityLabel="Введите имя сотрудника для подтверждения" autoCorrect={false}
              value={deleteName} onChangeText={setDeleteName} editable={!remove.isPending} style={styles.input} />
          </View>
        </BottomSheet>
      )}
      {renderStaffEditor()}
      {particles.overlay}
    </View>
  );
}

function StaffEditorNotice({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return <BottomSheet modal={448} visible title="Карточка сотрудника" onClose={onClose}
    footer={<Button title="Закрыть" variant="secondary" onPress={onClose} />}>
    <View style={styles.noticeBody}>{children}</View>
  </BottomSheet>;
}

/** PWA WorkShiftHistory: shift history with filters, now shown in the shifts workspace. */
export function WorkShiftHistory() {
  const { width } = useWindowDimensions();
  const client = useQueryClient();
  const push = useNotifications((s) => s.push);
  const { isOwner, canAction, canEditSection } = usePermissions();
  const mayManageStaff = isOwner || canAction('manageStaff');
  const mayCloseShift = canEditSection('staff') && canAction('closeShift');
  const [filters, setFilters] = useState<ShiftHistoryFilters>({ period: 'today' });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editingShift, setEditingShift] = useState<ShiftHistoryRow | null>(null);
  const [closingShift, setClosingShift] = useState<ShiftHistoryRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const historyQ = useShiftHistory(filters, true);
  const shiftActions = useShiftHistoryActions();
  const staffQ = useStaff('', '');
  const reportEmployees = useReportEmployees(true);
  const staffOptions = useMemo(() => [
    { value: '', label: 'Все сотрудники' },
    ...(reportEmployees.data ?? staffQ.data ?? []).map((m) => ({ value: m.id, label: m.name, translate: false })),
  ], [reportEmployees.data, staffQ.data]);
  const refresh = () => { void client.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-history'] }); };
  useSocketEvent('waiter:shift_started', refresh, [client]);
  useSocketEvent('waiter:shift_ended', refresh, [client]);
  useSocketEvent('waiter:shift_updated', refresh, [client]);

  const exportHistory = async () => {
    setExporting(true);
    try {
      await shareCsv(`shift-history-${filters.period}-${financeDay()}`, [
        ['Сотрудник', 'Роль', 'Дата', 'Пришел', 'Ушел', 'Отработал', 'Статус'],
        ...(historyQ.data?.items ?? []).map((row) => [row.employeeName, ROLE_LABEL[row.role], dateDMY(row.startedAt), timeHM(row.startedAt),
          row.endedAt ? timeHM(row.endedAt) : '—', durationLabel(row.durationMin), shiftStatusLabel(row.status)]),
      ]);
    } catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
    finally { setExporting(false); }
  };

  async function closeShift() {
    if (!closingShift || shiftActions.close.isPending) return;
    try {
      await shiftActions.close.mutateAsync(closingShift.id);
      push({ message: 'Смена закрыта', type: 'success', at: new Date().toISOString() });
      setClosingShift(null);
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }
  }

  return <View style={{ gap: spacing.md }}>
    <WorkspaceHeaderActions>
      <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт"
        disabled={!historyQ.data?.items.length || exporting} onPress={() => void exportHistory()} />
    </WorkspaceHeaderActions>
    <AnchoredSelectScope>
      <HistoryFilters filters={filters} setFilters={setFilters} staffOptions={staffOptions} loading={historyQ.isFetching}
        onRefresh={() => void historyQ.refetch()} />
    </AnchoredSelectScope>
    {historyQ.isError ? <View style={styles.historyError}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(historyQ.error)}</Text>
      <FastPressable accessibilityRole="button" onPress={() => void historyQ.refetch()}>
        <Text style={[styles.error, styles.underline]} translate>Повторить</Text>
      </FastPressable>
    </View> : <ShiftHistoryList data={historyQ.data} isLoading={historyQ.isLoading} expanded={expanded} wide={width >= 1280}
      onToggle={(id) => setExpanded((current) => (current === id ? null : id))}
      onEdit={canEditSection('staff') && mayManageStaff ? setEditingShift : undefined} onClose={mayCloseShift ? setClosingShift : undefined} />}
    {editingShift ? <ShiftEditModal row={editingShift} canChangeStatus={mayCloseShift} onClose={() => setEditingShift(null)} /> : null}
    {closingShift ? <BottomSheet visible title="Завершить смену вручную" presentation={width >= 768 ? 'dialog' : 'bottom'}
      dismissible={!shiftActions.close.isPending} onClose={() => setClosingShift(null)}
      footer={<View style={styles.deleteActions}>
        <Button title="Отмена" variant="secondary" size="md" disabled={shiftActions.close.isPending} onPress={() => setClosingShift(null)} />
        <Button title="Завершить смену" size="md" loading={shiftActions.close.isPending} onPress={() => void closeShift()} />
      </View>}>
      <Text style={styles.deleteText} translate>Завершить открытую смену сотрудника «{closingShift.employeeName}» текущим временем?</Text>
    </BottomSheet> : null}
  </View>;
}

function HistoryFilters({
  filters,
  setFilters,
  staffOptions,
  loading,
  onRefresh,
}: {
  filters: ShiftHistoryFilters;
  setFilters: React.Dispatch<React.SetStateAction<ShiftHistoryFilters>>;
  staffOptions: { value: string; label: string; translate?: boolean }[];
  loading: boolean;
  onRefresh: () => void;
}) {
  const today = warehouseLocalTime().date;
  return (
    <View style={styles.historyFilters} accessibilityRole="toolbar" accessibilityLabel="Фильтры истории смен">
      <ReportPeriodFilter preset={filters.period} today={today} label="Период истории смен" presets={HISTORY_PERIOD_OPTIONS}
        range={reportPeriodRange(filters.period, today, filters.from, filters.to)}
        onPreset={(period) => {
          if (period === 'today' || period === 'week' || period === 'month') {
            setFilters((current) => ({ ...current, period }));
          }
        }}
        onRange={(from, to) => setFilters((current) => ({ ...current, period: 'custom', from, to }))} />
      <Select
        value={filters.employeeId ?? ''}
        options={staffOptions}
        onChange={(employeeId) => setFilters((current) => ({ ...current, employeeId: employeeId || undefined }))}
        title="Сотрудник"
        style={styles.historySelect}
      />
      <Select
        value={filters.role ?? ''}
        options={HISTORY_ROLE_OPTIONS}
        onChange={(role) => setFilters((current) => ({ ...current, role: role || undefined }))}
        title="Роль сотрудника"
        style={styles.historySelect}
      />
      <FastPressable onPress={onRefresh} disabled={loading} style={[styles.refreshBtn, loading && styles.disabled]}>
        {loading ? <ActivityIndicator size="small" color={colors.textSecondary} />
          : <PwaIcon name="rotateCcw" size={16} color={colors.textSecondary} strokeWidth={2} />}
        <Text style={styles.refreshText} translate>Обновить</Text>
      </FastPressable>
    </View>
  );
}

const HISTORY_COLUMNS = [{ label: '', width: 36 }, { label: 'Сотрудник / роль', width: 200 }, { label: 'Дата', width: 110 }, { label: 'Пришел', width: 90 },
  { label: 'Ушел', width: 90 }, { label: 'Отработал', width: 120 }, { label: 'Статус', width: 130 }, { label: 'Действия', width: 190 }];
const HISTORY_TABLE_WIDTH = HISTORY_COLUMNS.reduce((total, column) => total + column.width, 0);

function ShiftHistoryList({ data, isLoading, expanded, wide, onToggle, onEdit, onClose }: {
  data: ShiftHistoryResponse | undefined;
  isLoading: boolean;
  expanded: string | null;
  wide: boolean;
  onToggle: (id: string) => void;
  onEdit?: (row: ShiftHistoryRow) => void;
  onClose?: (row: ShiftHistoryRow) => void;
}) {
  const t = useT();
  const rows = data?.items ?? [];
  const actions = (row: ShiftHistoryRow) => <ShiftRowActions row={row} onEdit={onEdit} onClose={onClose} />;
  return (
    <View style={styles.staffTableCard}>
      {isLoading ? <AdminLoadingSkeleton /> : rows.length === 0 ? <Text style={styles.empty} translate>Нет смен за выбранный период</Text> : <>
        {wide ? <SheetScrollView horizontal showsHorizontalScrollIndicator><View style={{ minWidth: HISTORY_TABLE_WIDTH, flex: 1 }}>
          <View style={styles.staffTableHead}>{HISTORY_COLUMNS.map((column, index) => <Text key={index}
            style={[styles.staffTableHeading, { width: column.width, textAlign: index === HISTORY_COLUMNS.length - 1 ? 'right' : 'left' }]} translate>{column.label}</Text>)}</View>
          {rows.map((row) => {
            const open = expanded === row.id;
            return <View key={row.id}>
              <FastPressable onPress={() => onToggle(row.id)} style={styles.staffTableRow}>
                <FastPressable style={[styles.staffCell, { width: 36, paddingHorizontal: 8 }]} onPress={() => onToggle(row.id)}
                  accessibilityRole="button" accessibilityLabel={`${t('Подробности смены')} ${row.employeeName}`} accessibilityState={{ expanded: open }}>
                  <Chevron open={open} />
                </FastPressable>
                <View style={[styles.staffCell, { width: 200 }]}>
                  <Text style={styles.staffName} numberOfLines={1}>{row.employeeName}</Text>
                  <Text style={styles.staffRole} translate>{ROLE_LABEL[row.role]}</Text>
                </View>
                <Text style={[styles.staffCellText, { width: 110 }]}>{dateDMY(row.startedAt)}</Text>
                <Text style={[styles.staffCellText, { width: 90 }]}>{timeHM(row.startedAt)}</Text>
                <Text style={[styles.staffCellText, { width: 90 }]}>{row.endedAt ? timeHM(row.endedAt) : '—'}</Text>
                <Text style={[styles.staffCellText, styles.staffCellStrong, { width: 120 }]}>{durationLabel(row.durationMin)}</Text>
                <View style={[styles.staffCell, { width: 130 }]}><ShiftStatusBadge status={row.status} /></View>
                <View style={[styles.staffCell, { width: 190 }]}>{actions(row)}</View>
              </FastPressable>
              {open ? <View style={styles.historyExpanded}><ShiftHistoryDetails row={row} /></View> : null}
            </View>;
          })}
        </View></SheetScrollView> : rows.map((row) => {
          const open = expanded === row.id;
          return <View key={row.id} style={styles.historyItem}>
            <View style={styles.historyItemHead}>
              <FastPressable style={styles.flexShrink} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => onToggle(row.id)}>
                <Text style={styles.staffName}>{row.employeeName}</Text>
                <Text style={styles.staffRole} translate>{ROLE_LABEL[row.role]}</Text>
              </FastPressable>
              <ShiftStatusBadge status={row.status} />
            </View>
            <View style={styles.historyItemTimes}>
              <Text style={styles.muted}>{financeDateTime(row.startedAt)} — {row.endedAt ? financeDateTime(row.endedAt) : '—'}</Text>
              <Text style={styles.muted}>{durationLabel(row.durationMin)}</Text>
            </View>
            {actions(row)}
            {open ? <ShiftHistoryDetails row={row} /> : null}
          </View>;
        })}
        <View style={styles.historySummary}>
          <Text style={styles.summaryText}>{t('Всего смен:')} <Text style={styles.summaryValue}>{data?.summary.shiftsCount ?? 0}</Text></Text>
          <Text style={styles.summaryText}>·</Text>
          <Text style={styles.summaryText}>{t('Общая выработка:')} <Text style={styles.summaryValue}>{durationLabel(data?.summary.totalDurationMin ?? 0)}</Text></Text>
          <Text style={styles.summaryText}>·</Text>
          <Text style={styles.summaryText}>{t('В смене сейчас:')} <Text style={styles.summaryValue}>{data?.summary.activeCount ?? 0}</Text></Text>
          {data?.summary.unclosedCount ? <Text style={[styles.summaryText, { color: colors.warning }]}>{t('Не закрыто:')} {data.summary.unclosedCount}</Text> : null}
        </View>
      </>}
    </View>
  );
}

function ShiftRowActions({ row, onEdit, onClose }: { row: ShiftHistoryRow; onEdit?: (row: ShiftHistoryRow) => void; onClose?: (row: ShiftHistoryRow) => void }) {
  return <View style={styles.rowActions}>
    {onEdit ? <RowActionButton kind="edit" label="Редактировать время смены" onPress={() => onEdit(row)} /> : null}
    {row.status !== 'closed' && onClose ? <Button title="Завершить смену" size="md" style={styles.closeShiftBtn} onPress={() => onClose(row)} /> : null}
  </View>;
}

function Chevron({ open }: { open: boolean }) {
  return <View style={open ? styles.chevronOpen : undefined}>
    <PwaIcon name="chevronRight" size={16} color={colors.textLight} strokeWidth={2} />
  </View>;
}

function ShiftStatusBadge({ status }: { status: ShiftHistoryRow['status'] }) {
  const tone =
    status === 'active'
      ? { backgroundColor: colors.successSoft, color: colors.success }
      : status === 'unclosed'
        ? { backgroundColor: colors.warningSoft, color: colors.warning }
        : { backgroundColor: colors.background, color: colors.textSecondary };
  return (
    <View style={[styles.statusBadge, { backgroundColor: tone.backgroundColor }]}>
      <Text style={[styles.statusText, { color: tone.color }]} translate>{shiftStatusLabel(status)}</Text>
    </View>
  );
}

const SHIFT_CHANGE_LABEL: Record<ShiftHistoryChange['kind'], string> = {
  correction: 'Исправление времени', 'manual-close': 'Ручное закрытие', 'self-close': 'Сотрудник закрыл смену',
  'auto-close': 'Автоматическое закрытие', 'cash-close': 'Закрытие вместе с кассовой сменой',
};

function ShiftHistoryDetails({ row }: { row: ShiftHistoryRow }) {
  const t = useT();
  const [changesOpen, setChangesOpen] = useState(false);
  const wide = useWindowDimensions().width >= 768;
  return (
    <View style={styles.historyDetails}>
      <View style={[styles.historyDetailColumns, wide && styles.historyDetailColumnsWide]}>
        <View style={[styles.detailGroup, wide && { width: 360 }]}>
          <DetailLine label="Начало" value={`${dateDMY(row.startedAt)} ${timeHM(row.startedAt)}`} />
          <DetailLine label="Окончание" value={row.endedAt ? `${dateDMY(row.endedAt)} ${timeHM(row.endedAt)}` : '—'} />
          <DetailLine label="Длительность" value={durationLabel(row.durationMin)} />
          <DetailLine label="Кто закрыл" value={row.closedBy ?? '—'} />
        </View>
        <View style={[styles.detailGroup, styles.flexShrink]}>
          <DetailLine label="Связанные заказы" value={`${row.ordersCount}`} />
          <DetailLine label="Оборот за смену" value={money(row.turnover)} />
          {row.orders.length > 0 ? (
            <View style={styles.orderGrid}>
              {row.orders.slice(0, 12).map((order, index) => (
                <View key={order.id} style={[styles.orderCell, index % 2 === 0 && styles.orderCellLeft]}>
                  <Text style={styles.orderNumber}>{displayOrderNumber(order.orderNumber)}</Text>
                  <Text style={styles.orderAmount}>{money(order.amount)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>
      {row.changes?.length ? <View>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: changesOpen }} onPress={() => setChangesOpen((open) => !open)}>
          <Text style={styles.changesToggle} translate>История изменений</Text>
        </FastPressable>
        {changesOpen ? row.changes.map((change, index) => <View key={change.id} style={[styles.change, index > 0 && styles.changeBorder]}>
          <Text style={styles.changeTitle}>{t(SHIFT_CHANGE_LABEL[change.kind])} · {financeDateTime(change.at)}{change.actorName ? ` · ${change.actorName}` : ''}</Text>
          <Text style={styles.changeText}>{t('Было')} {financeDateTime(change.oldTime.startedAt)} — {financeDateTime(change.oldTime.endedAt)}</Text>
          <Text style={styles.changeText}>{t('Стало')} {financeDateTime(change.newTime.startedAt)} — {financeDateTime(change.newTime.endedAt)}</Text>
          {change.reason ? <Text style={styles.changeReason}>{change.reason}</Text> : null}
        </View>) : null}
      </View> : null}
    </View>
  );
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailLine}>
      <Text style={styles.detailLabel} translate>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function ShiftEditModal({ row, canChangeStatus, onClose }: { row: ShiftHistoryRow; canChangeStatus: boolean; onClose: () => void }) {
  const t = useT();
  const actions = useShiftHistoryActions();
  const push = useNotifications((s) => s.push);
  const originalStart = toDateTimeLocal(row.startedAt);
  const originalEnd = toDateTimeLocal(row.endedAt);
  const [startedAt, setStartedAt] = useState(originalStart);
  const [endedAt, setEndedAt] = useState(originalEnd);
  const [openShift, setOpenShift] = useState(!row.endedAt);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const pending = actions.update.isPending;
  const changed = startedAt !== originalStart || openShift !== !row.endedAt || (!openShift && endedAt !== originalEnd);
  const startInstant = startedAt === originalStart ? row.startedAt : shiftTimeIso(startedAt);
  const endInstant = openShift ? null : endedAt === originalEnd ? row.endedAt : shiftTimeIso(endedAt);
  const datesValid = !!startInstant && (openShift || !!endInstant);
  const canSave = datesValid && changed && !!reason.trim();
  const submitting = React.useRef(false);
  const guarded = useGuardedEditorClose(changed || !!reason.trim(), onClose);

  async function submit(closeAfter = true): Promise<boolean> {
    if (!canSave || pending || submitting.current) return false;
    submitting.current = true;
    setError('');
    try {
      await actions.update.mutateAsync({
        id: row.id,
        ...(row.updatedAt ? { expectedUpdatedAt: row.updatedAt } : {}),
        reason: reason.trim(),
        ...(startInstant !== row.startedAt ? { startedAt: startInstant } : {}),
        ...(endInstant !== row.endedAt ? { endedAt: endInstant } : {}),
      });
      push({ message: 'Смена обновлена', type: 'success', at: new Date().toISOString() });
      guarded.markSaved();
      if (closeAfter) onClose();
      return true;
    } catch (err) {
      setError(apiError(err));
      return false;
    } finally {
      submitting.current = false;
    }
  }

  return (
    <BottomSheet modal={448} visible dismissible={!pending} onClose={guarded.close} title="Редактировать время смены"
      footer={<Button title="Сохранить" size="lg" fontWeight="600" loading={pending} disabled={!canSave} onPress={() => void submit()} />}>
      <View style={{ gap: spacing.md }}>
        <Text style={styles.muted}>{row.employeeName} · {t(ROLE_LABEL[row.role])} · {t('время Бишкека')}</Text>
        <ShiftDateTimeField label="Начало смены" value={startedAt} onChange={setStartedAt} />
        <FormCheckbox checked={openShift} disabled={!canChangeStatus || pending} accessibilityLabel="Смена еще открыта" gap={10} style={styles.checkRow}
          onChange={(checked) => {
            setOpenShift(checked);
            if (!checked && !endedAt) setEndedAt(financeLocalTime());
          }}><Text style={styles.checkLabel} translate>Смена еще открыта</Text></FormCheckbox>
        {!openShift ? <ShiftDateTimeField label="Окончание смены" value={endedAt} onChange={setEndedAt} /> : null}
        <View>
          <Text style={styles.fieldLabel} translate>Причина исправления</Text>
          <TextInput accessibilityLabel="Причина исправления" style={[styles.input, styles.textarea]} multiline maxLength={500}
            value={reason} editable={!pending} onChangeText={setReason} textAlignVertical="top" />
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </View>
    </BottomSheet>
  );
}

function ShiftRow({
  rowRef,
  name,
  widths,
  card,
  report,
  positionName,
  inactive,
  showShift,
  showTurnover,
  openLabel,
  open,
  onToggle,
  onEdit,
  onDelete,
}: {
  rowRef: (view: NativeView | null) => void;
  name: string;
  widths: { name: number; shift: number; turnover: number };
  /** A block on a phone instead of a table row. */
  card: boolean;
  report?: ShiftReportRow;
  positionName: string;
  inactive: boolean;
  showShift: boolean;
  showTurnover: boolean;
  openLabel: string;
  open: boolean;
  onToggle: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const t = useT();
  const waiterReport = report?.isWaiter ? report : undefined;
  return (
    <View ref={rowRef} collapsable={false}>
      <FastPressable onPress={waiterReport ? onToggle : undefined} disabled={!waiterReport} style={[styles.staffTableRow, card && styles.staffCard]}
        accessibilityState={waiterReport ? { expanded: open } : undefined}>
        <View style={[styles.staffCell, { width: 36, paddingHorizontal: 8 }]}>
          {waiterReport ? <Chevron open={open} /> : null}
        </View>
        <View style={[styles.staffCell, card ? styles.staffCardName : { width: widths.name }]}>
          <Text style={styles.staffName} numberOfLines={card ? undefined : 1}>{name}</Text>
          <Text style={styles.staffRole} numberOfLines={card ? undefined : 1}>{positionName}{inactive ? ` · ${t('Неактивен')}` : ''}</Text>
        </View>
        {card ? null : showShift ? <Text style={[styles.staffCellText, { width: widths.shift }]}>{report ? shiftLabel(report, openLabel) : '—'}</Text> : null}
        {card ? null : showTurnover ? <Text style={[styles.staffCellText, styles.staffCellStrong, { width: widths.turnover, textAlign: 'right' }]}>
          {waiterReport ? money(waiterReport.turnover) : '—'}
        </Text> : null}
        <View style={[styles.actions, { width: card ? undefined : 96, justifyContent: 'flex-end', paddingHorizontal: 12 }]}>
          {onEdit ? <RowActionButton kind="edit" label={`${t('Изменить')}: ${name}`} onPress={onEdit} /> : null}
          <RowActionsMenu label={`${t('Другие действия')}: ${name}`}
            actions={onDelete ? [{ label: 'Удалить', danger: true, onAction: onDelete }] : []} />
        </View>
        {card && (showShift || showTurnover) ? <View style={styles.staffCardMetrics}>
          {showShift ? <RecordMetric label="Смена" value={report ? shiftLabel(report, openLabel) : '—'} /> : null}
          {showTurnover ? <RecordMetric label="Оборот" value={waiterReport ? money(waiterReport.turnover) : '—'} /> : null}
        </View> : null}
      </FastPressable>
      {waiterReport && open ? <View style={styles.staffExpanded}><ShiftDetails row={waiterReport} onEdit={onEdit} /></View> : null}
    </View>
  );
}

function ShiftDetails({ row, onEdit }: { row: ShiftReportRow; onEdit?: () => void }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 1024;
  return (
    <View style={[styles.details, wide && styles.detailsWide]}>
      <View style={styles.detailsColumn}>
        <Text style={styles.detailsTitle} translate>Товарная разбивка:</Text>
        {row.categories.length === 0 ? (
          <Text style={styles.muted} translate>Продаж нет</Text>
        ) : (
          row.categories.map((cat) => <CategoryRow key={cat.categoryId} cat={cat} />)
        )}
        {onEdit ? <FastPressable accessibilityRole="button" onPress={onEdit} style={styles.profileLink}>
          <Text style={styles.link} translate>Редактировать профиль</Text>
        </FastPressable> : null}
      </View>

      <View style={[styles.detailsColumn, wide && styles.detailsColumnBorder]}>
        <Text style={styles.detailsTitle}>{t('Отмененные чеки')} ({row.cancellations.length}):</Text>
        {row.cancellations.length === 0 ? (
          <Text style={styles.muted} translate>Отмен нет</Text>
        ) : (
          row.cancellations.map((c, i) => (
            <Text key={i} style={styles.cancelLine}>
              <Text style={styles.muted}>{timeHM(c.time)}</Text> — {c.name}{' '}
              <Text style={styles.detailPrimary}>({money(c.amount)})</Text>
              <Text style={styles.muted}> — {t('Причина')}: {c.reason}</Text>
            </Text>
          ))
        )}
      </View>
    </View>
  );
}

function CategoryRow({ cat }: { cat: ShiftReportCategory }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <FastPressable onPress={() => setOpen((o) => !o)} style={styles.catRow} accessibilityState={{ expanded: open }}>
        <Chevron open={open} />
        <Text style={styles.catName} numberOfLines={1}>
          {cat.name}
        </Text>
        <Text style={styles.catQty} translate>
          {cat.qty} шт. <Text style={styles.muted}>({money(cat.amount)})</Text>
        </Text>
      </FastPressable>
      {open ? (
        <View style={styles.catItems}>
          {cat.items.map((it, i) => (
            <View key={i}>
              <View style={styles.catItemRow}>
                <Text style={styles.catItemName} numberOfLines={1}>
                  {it.name}
                </Text>
                <Text style={styles.catItemQty} translate>
                  {it.qty} шт. <Text style={styles.muted}>({money(it.amount)})</Text>
                </Text>
              </View>
              {it.components && it.components.length > 0 ? (
                <View style={styles.compBox}>
                  {it.components.map((c, j) => (
                    <View key={j} style={styles.catItemRow}>
                      <Text style={styles.compName} numberOfLines={1}>
                        {c.name}
                      </Text>
                      <Text style={styles.compQty} translate>{c.qty} шт.</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** PWA StaffEditor: «Карточка сотрудника» / «Добавление сотрудника». */
function StaffEditor({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const t = useT();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const isEdit = !!member;
  const [salaryOpen, setSalaryOpen] = useState(false);
  const { create, update } = useStaffMutations();
  const push = useNotifications((s) => s.push);
  const [name, setName] = useState(member?.name ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [prepStation, setPrepStation] = useState(member?.prepStation ?? '');
  const [positionId, setPositionId] = useState(member?.positionId ?? '');
  const currentUser = useAuth((state) => state.user);
  const { isOwner } = usePermissions();
  const financeAccess = useFinanceAccess(!isOwner && !!member);
  const canViewEmployeePayroll = !!member && member.role !== 'OWNER' && (isOwner || !!financeAccess.data?.canViewAll);
  const canAssignPosition = member?.role !== 'OWNER' && (!member || member.id !== currentUser?.id);
  const positions = useAssignableStaffPositions(canAssignPosition);
  const { stations } = usePrepStations();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState('');
  const [removePin, setRemovePin] = useState(false);
  const [isActive, setIsActive] = useState(member?.isActive ?? true);
  const [error, setError] = useState('');
  const saving = React.useRef(false);
  const dirty = name !== (member?.name ?? '') || phone !== (member?.phone ?? '') || prepStation !== (member?.prepStation ?? '')
    || positionId !== (member?.positionId ?? '') || !!password || !!pin || removePin || isActive !== (member?.isActive ?? true);
  const pending = create.isPending || update.isPending;
  const guarded = useGuardedEditorClose(dirty, onClose);
  const close = () => { if (!saving.current) guarded.close(); };
  const assignedPosition = positions.data?.find((position) => position.id === positionId);
  const role = assignedPosition?.role ?? member?.role;
  const hasStation = role === 'KITCHEN' || role === 'BAR';
  // The PIN opens a locked register: only the till's staff have one, not a plain waiter (the server checks the same).
  const cashier = member?.role !== 'OWNER' && assignedPosition?.permissions.terminalAccess === true
    && (assignedPosition.role !== 'WAITER' || CASHIER_ACTIONS.some((action) => assignedPosition.permissions.actions?.[action] === true));
  const positionOptions = (positions.data ?? []).map(({ id, name: label }) => ({ value: id, label, translate: false }));
  if (member?.positionId && !positionOptions.some(({ value }) => value === member.positionId)) {
    positionOptions.push({ value: member.positionId, label: member.positionName ?? ROLE_LABEL[member.role], translate: !member.positionName });
  }
  const validAssignment = !canAssignPosition || (!!assignedPosition && positions.isSuccess);
  const stationOptions = [
    { value: '', label: role === 'BAR' ? 'Бар (по умолчанию)' : 'Кухня (по умолчанию)', translate: true },
    ...stations.filter((station) => (station.isActive || station.id === prepStation) && station.id !== (role === 'BAR' ? 'kitchen' : 'bar'))
      .map(({ id, name: label, isBuiltIn, isActive: active }) => ({
        value: id, label: (isBuiltIn ? t(label) : label) + (active ? '' : ` · ${t('неактивна')}`), translate: false,
      })),
  ];
  if (prepStation && !stationOptions.some(({ value }) => value === prepStation)) {
    stationOptions.push({ value: prepStation, label: 'Текущая станция · недоступна', translate: true });
  }

  async function onSubmit(closeAfter = true): Promise<boolean> {
    if (saving.current || !validAssignment) return false;
    const phoneChanged = phone !== member?.phone;
    if (phoneChanged && !isAccountPhone(phone)) {
      setError(ACCOUNT_PHONE_ERROR);
      return false;
    }
    if (!isEdit && !password) {
      setError('Укажите пароль');
      return false;
    }
    if (cashier && pin && pin.length !== 4) {
      setError('ПИН-код — 4 цифры');
      return false;
    }
    saving.current = true;
    setError('');
    const assignmentPatch = canAssignPosition ? { positionId } : {};
    try {
      if (isEdit) {
        await update.mutateAsync({
          id: member!.id,
          name,
          ...(phoneChanged ? { phone } : {}),
          ...(hasStation ? { prepStation: prepStation || null } : {}),
          isActive,
          ...assignmentPatch,
          ...(password ? { password } : {}),
          ...(!cashier ? {} : pin ? { pin } : removePin ? { pin: '' } : {}),
        });
        push({ message: 'Сотрудник обновлён', type: 'success', at: new Date().toISOString() });
      } else {
        await create.mutateAsync({ name, phone, password, positionId, ...(cashier && pin ? { pin } : {}), ...(hasStation ? { prepStation: prepStation || null } : {}) });
        push({ message: 'Сотрудник добавлен', type: 'success', at: new Date().toISOString() });
      }
      guarded.markSaved();
      if (closeAfter) onClose();
      return true;
    } catch (err) {
      const message = apiError(err);
      setError(message);
      push({ message, type: 'error', at: new Date().toISOString() });
      return false;
    } finally {
      saving.current = false;
    }
  }

  const openPayroll = () => {
    if (!member) return;
    confirmEditorNavigation(() => {
      openPayrollEmployee(member.id);
      onClose();
      navigation.navigate('Admin', { section: 'finance', view: 'payroll' });
    });
  };

  return (
    <BottomSheet
      visible
      onClose={close}
      dismissible={!pending}
      title={isEdit ? 'Карточка сотрудника' : 'Добавление сотрудника'}
      panelStyle={{ maxWidth: 576 }}
      footer={<View style={styles.deleteActions}>
        <Button title="Отмена" variant="secondary" size="md" disabled={pending} onPress={close} />
        <Button title="Сохранить" size="md" loading={pending} disabled={!validAssignment} onPress={() => void onSubmit()} />
      </View>}
    >
      <View style={styles.editorBody}>
        <EditorField label="Имя и фамилия сотрудника">
          <InputField accessibilityLabel="Имя и фамилия сотрудника" value={name} onChangeText={setName}
            editable={!pending} autoFocus={!isEdit} style={styles.compactInput} />
        </EditorField>
        <EditorField label="Номер телефона">
          <PhoneInput value={phone} onChange={setPhone} disabled={pending} compact />
        </EditorField>
        <EditorField label="Должность">
          <Select
            title="Должность"
            value={member?.role === 'OWNER' ? 'owner' : positionId}
            placeholder={positions.isPending && canAssignPosition ? 'Загрузка должностей…' : 'Выберите должность'}
            disabled={!canAssignPosition || positions.isPending || positions.isError || pending}
            onChange={(value) => {
              const nextPosition = positions.data?.find(({ id }) => id === value);
              if (!nextPosition) return;
              setPositionId(value);
              if (nextPosition.role !== role) setPrepStation('');
            }}
            options={member?.role === 'OWNER' ? [{ value: 'owner', label: 'Владелец' }] : positionOptions}
            style={styles.compactSelect}
          />
          <Text style={styles.hint} translate>Должность определяет права доступа и ставки по умолчанию.</Text>
          {(isOwner && member && member.role !== 'OWNER') || canViewEmployeePayroll ? <View style={styles.links}>
            {isOwner && member && member.role !== 'OWNER' ? <FastPressable accessibilityRole="button" onPress={() => setSalaryOpen(true)}>
              <Text style={styles.link} translate>Настроить личные ставки</Text>
            </FastPressable> : null}
            {canViewEmployeePayroll ? <FastPressable accessibilityRole="link" onPress={openPayroll}>
              <Text style={styles.link} translate>Зарплата сотрудника</Text>
            </FastPressable> : null}
          </View> : null}
          {assignedPosition ? <View style={styles.accessBox}>
            <Text style={styles.accessTitle} translate>Доступ по должности</Text>
            <Text style={styles.accessText}>{positionAccessParts(assignedPosition.role, assignedPosition.permissions).map((part) => t(part)).join(', ')}</Text>
          </View> : null}
          {canAssignPosition && positions.isError ? <View style={styles.inlineError}>
            <Text accessibilityRole="alert" style={styles.hintError} translate>Не удалось загрузить должности.</Text>
            <FastPressable accessibilityRole="button" onPress={() => void positions.refetch()}>
              <Text style={[styles.hintError, styles.underline]} translate>Повторить</Text>
            </FastPressable>
          </View> : null}
          {canAssignPosition && positions.isSuccess && !positions.data.length ? <Text accessibilityRole="text" style={styles.hint} translate>
            {isOwner ? 'Сначала создайте должность в разделе «Персонал → Должности».' : 'Нет доступных должностей. Владелец должен настроить права и должности.'}
          </Text> : null}
        </EditorField>
        {hasStation ? <EditorField label="Станция приготовления">
          <Select title="Станция приготовления" value={prepStation} onChange={setPrepStation} disabled={!canAssignPosition || pending}
            options={stationOptions} style={styles.compactSelect} />
          <Text style={styles.hint} translate>Определяет, заказы какого цеха видит сотрудник.</Text>
        </EditorField> : null}
        <EditorField label={isEdit ? 'Новый пароль' : 'Пароль для входа'}>
          <InputField
            accessibilityLabel={isEdit ? 'Новый пароль' : 'Пароль для входа'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!pending}
            placeholder={isEdit ? 'Оставьте пустым' : 'Пароль для входа'}
            style={styles.compactInput}
            rightSlot={<FastPressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              onPress={() => setShowPassword((visible) => !visible)} hitSlop={8}>
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.textMuted} />
            </FastPressable>}
          />
        </EditorField>
        {cashier ? <EditorField label="ПИН-код для кассы">
          <InputField
            accessibilityLabel="ПИН-код для кассы"
            value={pin}
            onChangeText={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            autoComplete="off"
            autoCorrect={false}
            maxLength={4}
            editable={!removePin && !pending}
            placeholder={member?.hasPin ? 'Задан. Введите новый, чтобы сменить' : '4 цифры'}
            style={styles.compactInput}
          />
          <Text style={styles.hint} translate>По нему сотрудник открывает заблокированную кассу под своим именем. Поле есть только у кассиров.</Text>
          {member?.hasPin ? <FormCheckbox checked={removePin} disabled={pending} accessibilityLabel="Убрать ПИН-код" gap={10}
            style={[styles.checkRow, styles.pinRemove]} onChange={(checked) => { setRemovePin(checked); if (checked) setPin(''); }}>
            <Text style={styles.checkLabel} translate>Убрать ПИН-код</Text>
          </FormCheckbox> : null}
        </EditorField> : null}
        {isEdit ? <EditorField label="Статус">
          <FormCheckbox checked={isActive} disabled={member?.id === currentUser?.id || pending} onChange={setIsActive}
            accessibilityLabel="Может входить в систему" gap={10} style={styles.checkRow}>
            <Text style={styles.checkLabel} translate>Может входить в систему</Text>
          </FormCheckbox>
        </EditorField> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
      </View>
      {salaryOpen && member ? <EmployeeSalarySheet id={member.id} name={member.name} onClose={() => setSalaryOpen(false)} /> : null}
    </BottomSheet>
  );
}

function EditorField({ label, children }: { label: string; children: React.ReactNode }) {
  return <DocumentField label={label} labelWidth={210}>{children}</DocumentField>;
}

/** One set of widths for the staff table header, rows and total width (PWA sizes them to content, min 520). */
const STAFF_WIDTHS = { name: 160, shift: 160, turnover: 110 };

const styles = StyleSheet.create({
  staffCards: { width: '100%' },
  staffCard: { flexWrap: 'wrap', paddingVertical: 6 },
  staffCardName: { flex: 1, minWidth: 0 },
  staffCardMetrics: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', paddingLeft: 36, paddingBottom: 6 },
  particleFrame: { flex: 1 },
  tableError: { paddingHorizontal: spacing.lg, paddingVertical: 10, fontSize: fontSize.sm, color: colors.danger },
  deleteText: { fontSize: fontSize.sm, color: colors.textSecondary },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  staffToolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  searchField: { width: 200, maxWidth: '100%' },
  staffFilters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  filterField: { minWidth: 140, height: 36, borderRadius: 8 },
  deleteActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  staffToolbarActions: { marginLeft: 'auto', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  toolbarLabel: { fontSize: 14, color: colors.textSecondary },
  toolbarButton: { height: 36, borderRadius: 8, paddingHorizontal: 12 },
  staffTableCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.white, overflow: 'hidden' },
  staffTableHead: { flexDirection: 'row', backgroundColor: colors.background, borderBottomWidth: 1, borderColor: colors.border },
  staffTableHeading: { paddingHorizontal: 12, paddingVertical: 10, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  staffTableRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border },
  staffCell: { paddingHorizontal: 12, paddingVertical: 10 },
  staffCellText: { paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: colors.textSecondary },
  staffCellStrong: { fontWeight: '500', color: colors.textPrimary },
  staffExpanded: { paddingHorizontal: 12, paddingVertical: 12, backgroundColor: colors.background, borderBottomWidth: 1, borderColor: colors.border },
  historyExpanded: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.background, borderBottomWidth: 1, borderColor: colors.border },
  historySummary: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 4, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.background, borderTopWidth: 1, borderColor: colors.border },
  historyFilters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  historySelect: { minWidth: 176, height: 40, flexGrow: 1 },
  historyError: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: 24 },
  historyItem: { padding: 12, gap: 8, borderBottomWidth: 1, borderColor: colors.border },
  historyItemHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  historyItemTimes: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
  flexShrink: { flex: 1, minWidth: 0 },
  rowActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  closeShiftBtn: { height: 32, paddingHorizontal: 12 },
  refreshBtn: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
  },
  disabled: { opacity: 0.6 },
  refreshText: { fontSize: fontSize.sm, color: colors.textSecondary },
  empty: { paddingVertical: 48, textAlign: 'center', color: colors.textMuted },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  staffName: { fontSize: 14, fontWeight: '500', color: colors.textPrimary, flexShrink: 1 },
  staffRole: { marginTop: 2, fontSize: fontSize.xs, color: colors.textMuted },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusBadge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  statusText: { fontSize: fontSize.xs, fontWeight: '500' },
  summaryText: { fontSize: fontSize.xs, color: colors.textMuted },
  summaryValue: { fontWeight: '500', color: colors.textSecondary },

  historyDetails: { gap: 8 },
  historyDetailColumns: { gap: 8 },
  historyDetailColumnsWide: { flexDirection: 'row', columnGap: 32 },
  detailGroup: { gap: 6 },
  details: { gap: 24 },
  detailsWide: { flexDirection: 'row' },
  detailsColumn: { flex: 1, minWidth: 0 },
  detailsColumnBorder: { borderLeftWidth: 1, borderColor: colors.border, paddingLeft: 24 },
  detailsTitle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary, marginBottom: 8 },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  detailPrimary: { color: colors.textPrimary },
  detailLine: { flexDirection: 'row', gap: 16 },
  detailLabel: { width: 140, fontSize: fontSize.sm, color: colors.textMuted },
  detailValue: { flex: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  orderGrid: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', maxWidth: 576, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white, overflow: 'hidden' },
  orderCell: { width: '50%', flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.border },
  orderCellLeft: { borderRightWidth: 1 },
  orderNumber: { fontSize: fontSize.sm, color: colors.textSecondary },
  orderAmount: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  changesToggle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary, paddingVertical: 4 },
  change: { gap: 4, paddingVertical: 8 },
  changeBorder: { borderTopWidth: 1, borderColor: colors.border },
  changeTitle: { fontSize: fontSize.xs, fontWeight: '500', color: colors.textPrimary },
  changeText: { fontSize: fontSize.xs, color: colors.textSecondary },
  changeReason: { fontSize: fontSize.xs, color: colors.textMuted },
  cancelLine: { fontSize: fontSize.sm, color: colors.textSecondary, marginBottom: 6 },
  profileLink: { marginTop: 12, alignSelf: 'flex-start' },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },

  catRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4, paddingHorizontal: 6 },
  catName: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  catQty: { marginLeft: 'auto', fontSize: fontSize.sm, color: colors.textSecondary },
  catItems: { paddingLeft: 28, gap: 2, paddingVertical: 2 },
  catItemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  catItemName: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.textSecondary },
  catItemQty: { fontSize: fontSize.sm, color: colors.textSecondary },
  compBox: { marginTop: 2, borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 12, gap: 2 },
  compName: { flex: 1, minWidth: 0, fontSize: fontSize.xs, color: colors.textMuted },
  compQty: { fontSize: fontSize.xs, color: colors.textMuted },

  editorBody: { gap: 12, paddingVertical: 8 },
  noticeBody: { paddingVertical: spacing.sm },
  noticeText: { fontSize: fontSize.sm, color: colors.textSecondary },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: fontSize.base,
    color: colors.textPrimary,
    backgroundColor: colors.white,
  },
  textarea: { height: undefined, minHeight: 64, paddingTop: 10, paddingBottom: 10 },
  compactInput: { height: 36, borderRadius: 6, fontSize: fontSize.sm },
  compactSelect: { height: 36, borderRadius: 6 },
  hint: { marginTop: 8, fontSize: fontSize.xs, color: colors.textMuted },
  hintError: { fontSize: fontSize.xs, color: colors.danger },
  inlineError: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  underline: { textDecorationLine: 'underline' },
  links: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8 },
  accessBox: { marginTop: 8, borderRadius: 8, backgroundColor: colors.background, padding: 12 },
  accessTitle: { fontSize: fontSize.xs, fontWeight: '500', color: colors.textPrimary },
  accessText: { marginTop: 4, fontSize: fontSize.xs, color: colors.textSecondary },
  fieldLabel: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  checkRow: { minHeight: 36 },
  pinRemove: { marginTop: 8 },
  checkLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
