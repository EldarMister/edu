import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useSocketEvent } from '@/services/socket';
import { useAuth } from '@/store/auth';
import { colors, fontSize, radius, spacing, useThemeMode } from '@/theme';
import type { Role } from '@/types';
import { warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { WarehouseDirectorySearch } from './WarehouseDirectoryTable';
import { WorkShiftHistory } from './StaffScreen';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { AdminIcon } from './adminIcons';

interface EmployeeShift {
  id: string;
  name: string;
  role: Role;
  position: string | null;
  active: { id: string; startedAt: string } | null;
  request: { id: string; requestedAt: string } | null;
}
type ShiftKind = 'start' | 'approve' | 'reject' | 'close';
type ShiftAction = { employee: EmployeeShift; kind: ShiftKind };
const registerKey = ['admin', 'staff', 'work-shifts'] as const;
const ACTIONS: Record<ShiftKind, { label: string; icon: PwaIconName | 'x'; border: string; background: string; color: string; dark?: string }> = {
  start: { label: 'Начать смену', icon: 'clock', border: 'rgba(0, 91, 255, 0.3)', background: colors.primarySoft, color: colors.primary },
  approve: { label: 'Подтвердить начало', icon: 'check', border: 'rgba(22, 163, 74, 0.3)', background: colors.successSoft, color: '#166534', dark: colors.success },
  reject: { label: 'Отклонить запрос', icon: 'x', border: colors.border, background: 'transparent', color: colors.textSecondary },
  close: { label: 'Завершить смену', icon: 'logout', border: 'rgba(245, 158, 11, 0.3)', background: colors.warningSoft, color: '#854D0E', dark: colors.warning },
};
const ROLE_LABEL: Record<Role, string> = { OWNER: 'Владелец', ADMIN: 'Администратор', WAITER: 'Официант', KITCHEN: 'Кухня', BAR: 'Бар' };

/** PWA useWorkShiftRegister: сотрудники со сменами и заявками на начало смены; обновляется по событиям сервера. */
export function useWorkShiftRegister(enabled: boolean, refetchInterval = 15_000) {
  const qc = useQueryClient();
  const refresh = () => { if (enabled) void qc.invalidateQueries({ queryKey: registerKey }); };
  useSocketEvent('staff:shift_request_updated', refresh, [qc, enabled]);
  useSocketEvent('waiter:shift_started', refresh, [qc, enabled]);
  useSocketEvent('waiter:shift_ended', refresh, [qc, enabled]);
  useSocketEvent('waiter:shift_updated', refresh, [qc, enabled]);
  return useQuery({ queryKey: registerKey, enabled, refetchInterval,
    queryFn: async () => (await api.get<EmployeeShift[]>('/admin/work-shifts')).data });
}

/** Port of PWA pages/WorkShiftsPage.tsx: current shifts register with the shift history tab in the header. */
export function WorkShiftsScreen() {
  const t = useT();
  const dark = useThemeMode() === 'dark';
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<ShiftAction | null>(null);
  const { canEditSection } = usePermissions();
  const ownId = useAuth((state) => state.user?.id);
  const qc = useQueryClient();
  const query = useWorkShiftRegister(tab === 'active');
  const change = useMutation({
    mutationFn: ({ employee, kind }: ShiftAction) => {
      if (kind === 'close') return api.post(`/admin/staff/shift-history/${employee.active!.id}/close`);
      const url = `/admin/work-shifts/${employee.id}`;
      if (kind === 'reject') return api.post(`${url}/requests/${employee.request!.id}/reject`);
      return api.post(`${url}/start`, { requestId: kind === 'approve' ? employee.request!.id : undefined });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'staff'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'finance'] }),
      ]);
      setAction(null);
    },
  });
  const term = search.trim().toLocaleLowerCase('ru');
  const rows = (query.data ?? []).filter((row) => `${row.name} ${row.position ?? t(ROLE_LABEL[row.role])}`
    .toLocaleLowerCase('ru').includes(term))
    .sort((a, b) => Number(!!b.request) - Number(!!a.request));
  const close = () => { if (!change.isPending) setAction(null); };
  const wide = width >= 640;

  return <>
    <WorkspaceHeaderActions>
      <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel={t('Раздел смен')}>
        {(['active', 'history'] as const).map((key) => <FastPressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
          onPress={() => { setAction(null); setTab(key); }} style={styles.tab}>
          <Text style={[styles.tabText, tab === key && styles.tabTextActive]} translate>{key === 'active' ? 'Текущие смены' : 'История смен'}</Text>
          {tab === key ? <View style={styles.tabBar} /> : null}
        </FastPressable>)}
      </View>
    </WorkspaceHeaderActions>
    <SheetScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {tab === 'history' ? <WorkShiftHistory /> : <>
        <WarehouseDirectorySearch label="Поиск сотрудника" value={search} onChange={setSearch} />
        {query.isPending ? <AdminLoadingSkeleton /> : query.isError ? <View style={{ gap: spacing.sm }}>
          <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
        </View> : !rows.length ? <Text style={styles.empty} translate>Ничего не найдено</Text> : <View style={styles.table}>
          {wide ? <View style={[styles.row, styles.head]}>
            <Text style={[styles.headText, styles.colName]} translate>Сотрудник</Text>
            <Text style={[styles.headText, styles.colState]} translate>Рабочая смена</Text>
            <Text style={[styles.headText, styles.colTime]} translate>Время (Бишкек)</Text>
            <View style={styles.colActions} />
          </View> : null}
          {rows.map((employee, index) => {
            const { active, request } = employee;
            const time = active?.startedAt ?? request?.requestedAt;
            const choices: ShiftKind[] = active ? ['close'] : request ? ['approve', 'reject'] : ['start'];
            const state = <Text style={[styles.cell, styles.colState, { color: active ? colors.success : request ? colors.warning : colors.textMuted }]} translate>
              {active ? 'Активна' : request ? 'Ожидает подтверждения' : 'Не начата'}
            </Text>;
            return <View key={employee.id} style={[styles.row, !wide && styles.rowStacked, index > 0 && styles.rowBorder]}>
              <View style={styles.colName}>
                <Text style={styles.name}>{employee.name}</Text>
                <Text style={styles.position}>{employee.position ?? t(ROLE_LABEL[employee.role])}</Text>
              </View>
              {state}
              <Text style={[styles.cell, styles.colTime]}>{time ? warehouseTimeDisplay(time) : '—'}</Text>
              <View style={[styles.colActions, !wide && styles.actionsStacked]}>
                {canEditSection('staff') && (active || employee.id !== ownId) ? choices.map((kind) => {
                  const meta = ACTIONS[kind];
                  const color = dark ? meta.dark ?? meta.color : meta.color;
                  return <FastPressable key={kind} accessibilityRole="button" onPress={() => { change.reset(); setAction({ kind, employee }); }}
                    style={[styles.action, { borderColor: meta.border, backgroundColor: meta.background }]}>
                    {meta.icon === 'x' ? <AdminIcon name="x" size={16} color={color} /> : <PwaIcon name={meta.icon} size={16} color={color} />}
                    <Text style={[styles.actionText, { color }]} numberOfLines={1} translate>{meta.label}</Text>
                  </FastPressable>;
                }) : null}
              </View>
            </View>;
          })}
        </View>}
      </>}
    </SheetScrollView>
    {action ? <BottomSheet visible title={ACTIONS[action.kind].label} onClose={close} presentation={width >= 768 ? 'dialog' : 'bottom'}
      footer={<View style={styles.footer}>
        <Button title="Отмена" variant="secondary" size="md" disabled={change.isPending} onPress={close} />
        <Button title={ACTIONS[action.kind].label} size="md" loading={change.isPending} onPress={() => change.mutate(action)} />
      </View>}>
      <Text style={styles.name}>{action.employee.name}</Text>
      {change.isError ? <Text style={[styles.error, { marginTop: spacing.sm }]} accessibilityRole="alert">{apiError(change.error)}</Text> : null}
    </BottomSheet> : null}
  </>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  tab: { height: 36, justifyContent: 'center', paddingHorizontal: 2 },
  tabText: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  tabTextActive: { color: colors.primary },
  tabBar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, borderRadius: 1, backgroundColor: colors.primary },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  head: { paddingVertical: 10, backgroundColor: colors.background },
  headText: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
  colName: { flex: 1.4, minWidth: 0 },
  colState: { flex: 1.1 },
  colTime: { flex: 1 },
  colActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, minWidth: 176 },
  actionsStacked: { justifyContent: 'flex-start' },
  name: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  position: { fontSize: fontSize.xs, color: colors.textMuted },
  cell: { fontSize: fontSize.sm, color: colors.textPrimary },
  action: { width: 176, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12,
    borderWidth: 1, borderRadius: radius.sm },
  actionText: { fontSize: 13, fontWeight: '500' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  error: { fontSize: fontSize.sm, color: colors.danger },
  empty: { paddingVertical: 32, textAlign: 'center', color: colors.textMuted },
});
