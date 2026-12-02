import { ActivityIndicator, View } from '@/components/themed';
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { Button, Toggle } from '@/components/ui';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { colors, fontSize, radius, spacing } from '@/theme';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import {
  useAdminHalls,
  useHallMutations,
  useFloorPlanMutations,
  useTableMutations,
  useTablesOverview,
  type AdminHall,
  type AdminTableItem,
} from '@/services/api/admin';
import type { TableStatus } from '@/types';
import { TableQrModal } from './TableQrModal';
import { HallFloorPlanEditor } from './HallFloorPlanEditor';
import { TableEditor } from './TableEditor';
import { AdminIcon } from './adminIcons';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { usePublicSettings } from '@/services/api/settings';
import { tableLabel } from '@/utils/floorPlan';

export type TablesView = 'list' | 'map';

/** Столы и залы — порт PWA TablesPage: «Список столов» (аккордеон залов) и «Редактор столов» (карта). */
export function TablesScreen({ view = 'map', onViewChange }: { view?: TablesView; onViewChange?: (view: TablesView) => void }) {
  const t = useT();
  const focused = useIsFocused();
  const overview = useTablesOverview();
  const hallsQ = useAdminHalls();
  const settings = usePublicSettings();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('tables');
  const { setMode } = useFloorPlanMutations();
  const { remove: removeHall } = useHallMutations();
  const { remove: removeTable } = useTableMutations();
  const push = useNotifications((s) => s.push);
  const particles = useDeletionParticles();
  const [localView, setLocalView] = useState<TablesView>(view);
  const mapView = (onViewChange ? view : localView) !== 'list';
  // PWA: the tables view is part of the route, so an unsaved floor plan asks before switching.
  const setView = (next: TablesView) => confirmEditorNavigation(() => { setLocalView(next); onViewChange?.(next); });

  const [hallModal, setHallModal] = useState<AdminHall | null | 'new'>(null);
  const [hallToDelete, setHallToDelete] = useState<{ hall: AdminHall; confirmation: string } | null>(null);
  const hallDeleteConfirmed = !!hallToDelete && hallToDelete.confirmation.trim() === hallToDelete.hall.name.trim();
  const [tableModal, setTableModal] = useState<{ hall: AdminHall; table: AdminTableItem | null; copy?: AdminTableItem } | null>(null);
  const [tableToDelete, setTableToDelete] = useState<{ table: AdminTableItem; onRemoved?: () => void } | null>(null);
  const [qrModal, setQrModal] = useState<{ table: AdminTableItem; hallName: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [accordionReady, setAccordionReady] = useState(false);

  const o = overview.data;
  const halls = hallsQ.data ?? [];
  const tableToDeleteHall = halls.find((hall) => hall.id === tableToDelete?.table.hallId);

  React.useLayoutEffect(() => {
    if (!focused) return;
    useRadioVisibility.setState({ adminTablesOpen: true });
    return () => useRadioVisibility.setState({ adminTablesOpen: false });
  }, [focused]);

  useEffect(() => {
    if (accordionReady || halls.length === 0) return;
    setCollapsed(new Set(halls.slice(1).map((h) => h.id)));
    setAccordionReady(true);
  }, [accordionReady, halls]);

  const toggleHall = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function changeMode(useMap: boolean) {
    if (!editable || setMode.isPending) return;
    try {
      await setMode.mutateAsync(useMap);
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }
  }

  async function deleteHall() {
    if (!editable || !hallToDelete || !hallDeleteConfirmed || removeHall.isPending) return;
    try {
      await removeHall.mutateAsync(hallToDelete.hall.id);
      setHallToDelete(null);
      push({ message: 'Зал удалён', type: 'danger', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function requestTableDelete(table: AdminTableItem, onRemoved?: () => void) {
    if (!editable || removeTable.isPending) return;
    removeTable.reset();
    setTableToDelete({ table, onRemoved: onRemoved ?? particles.capture(table.id) });
  }

  function confirmTableDelete() {
    if (!editable || !tableToDelete || removeTable.isPending) return;
    const { table, onRemoved } = tableToDelete;
    removeTable.mutate(table.id, {
      onSuccess: () => {
        setTableToDelete(null);
        onRemoved?.();
        push({ message: 'Стол удалён', type: 'danger', at: new Date().toISOString() });
      },
    });
  }

  const modeButtons = <View style={styles.modeRow}>
    <Text style={styles.modeLabel} translate>На кассе по умолчанию</Text>
    <View style={styles.segment} accessibilityLabel={t('Режим залов на кассе по умолчанию')}>
      {([false, true] as const).map((map) => {
        const pressed = map ? settings.data?.useFloorPlan === true : settings.isSuccess && !settings.data?.useFloorPlan;
        return <FastPressable key={String(map)} accessibilityRole="button" accessibilityState={{ selected: pressed }}
          disabled={!editable || !settings.isSuccess || setMode.isPending}
          onPress={() => { if (!!settings.data?.useFloorPlan !== map) void changeMode(map); }}
          style={[styles.segmentButton, pressed && styles.segmentActive, (!editable || !settings.isSuccess) && styles.dim]}>
          <Text style={[styles.segmentText, pressed && styles.segmentTextActive]} translate>{map ? 'Карта зала' : 'Обычные кнопки'}</Text>
        </FastPressable>;
      })}
    </View>
  </View>;

  const top = <>
    <View style={styles.topRow}>
      <View style={styles.segment} accessibilityLabel={t('Раздел столов')}>
        {(['list', 'map'] as const).map((key) => {
          const active = (key === 'map') === mapView;
          return <FastPressable key={key} accessibilityRole="button" accessibilityState={{ selected: active }}
            onPress={() => setView(key)} style={[styles.segmentButton, active && styles.segmentActive]}>
            <Text style={[styles.segmentText, active && styles.segmentTextActive]} translate>{key === 'list' ? 'Список столов' : 'Редактор столов'}</Text>
          </FastPressable>;
        })}
      </View>
      {!mapView ? modeButtons : null}
    </View>
    {editable && !mapView ? <WorkspaceHeaderActions>
      <Button title={t('Добавить зал')} icon="plus" size="md" onPress={() => setHallModal('new')} />
    </WorkspaceHeaderActions> : null}
    <View style={styles.summary}>
      <Sum label="Залов" value={o ? String(o.hallsCount) : '—'} />
      <Sep />
      <Sum label="Столов" value={o ? String(o.tablesCount) : '—'} />
      <Sep />
      <Sum label="Активных" value={o ? String(o.activeTablesCount) : '—'} />
      <Sep />
      <Sum label="Занятых" value={o ? String(o.occupiedCount) : '—'} />
    </View>
  </>;

  const state = hallsQ.isLoading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
    : hallsQ.isError ? <Text style={styles.error} accessibilityRole="alert">{apiError(hallsQ.error)}</Text> : null;

  return (
    <View style={styles.particleFrame}>
      {mapView ? <View style={styles.mapPage}>
        {top}
        {state ?? <HallFloorPlanEditor halls={halls} editable={editable} useMap={settings.data?.useFloorPlan}
          onAddHall={() => setHallModal('new')}
          onEditHall={setHallModal}
          onRemoveHall={(hall) => setHallToDelete({ hall, confirmation: '' })}
          onAdd={(hall) => setTableModal({ hall, table: null })}
          onEdit={(hall, table) => setTableModal({ hall, table })}
          onCopy={(hall, copy) => setTableModal({ hall, table: null, copy })}
          onRemove={requestTableDelete} />}
      </View> : <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {top}
        {state ?? halls.map((hall) => {
          const isCollapsed = collapsed.has(hall.id);
          return (
            <View key={hall.id} style={styles.hallCard}>
              <View style={[styles.hallHead, !isCollapsed && styles.hallHeadBorder]}>
                <FastPressable style={styles.hallTitleBtn} onPress={() => toggleHall(hall.id)} accessibilityState={{ expanded: !isCollapsed }}>
                  <Chevron expanded={!isCollapsed} />
                  <View style={{ minWidth: 0, flex: 1 }}>
                    <Text style={styles.hallName} numberOfLines={1}>{hall.name}</Text>
                    <Text style={styles.hallSub}>{hall.tables.length} {t('столов')}{hall.useFloorPlan == null ? '' : ` · ${t(hall.useFloorPlan ? 'Карта зала' : 'Обычные кнопки')}`}</Text>
                  </View>
                </FastPressable>
                {!hall.isActive ? <View style={styles.offBadge}><Text style={styles.offBadgeText} translate>отключён</Text></View> : null}
                <View style={styles.hallActions}>
                  {editable ? <>
                    <FastPressable onPress={() => setTableModal({ hall, table: null })} style={styles.addTableBtn}>
                      <AdminIcon name="plus" size={16} color={colors.textPrimary} />
                      <Text style={styles.addTableText} translate>Стол</Text>
                    </FastPressable>
                    <IconBtn icon="edit" label="Изменить зал" onPress={() => setHallModal(hall)} />
                    <IconBtn icon="trash" label="Удалить зал" danger onPress={() => setHallToDelete({ hall, confirmation: '' })} />
                  </> : null}
                  <FastPressable onPress={() => toggleHall(hall.id)} hitSlop={4} style={styles.iconBtn}
                    accessibilityLabel={isCollapsed ? 'Развернуть' : 'Свернуть'}>
                    <Chevron expanded={!isCollapsed} />
                  </FastPressable>
                </View>
              </View>

              {!isCollapsed ? (
                hall.tables.length === 0 ? (
                  <Text style={styles.emptyTables} translate>В зале пока нет столов</Text>
                ) : (
                  hall.tables.map((table, i) => (
                    <View key={table.id} ref={(row) => particles.register(table.id, row)} collapsable={false}
                      style={[styles.tableRow, i > 0 && styles.tableRowBorder]}>
                      <View style={styles.tableLeft}>
                        <View style={styles.numBadge}><Text style={styles.numBadgeText}>{table.number}</Text></View>
                        <View style={{ minWidth: 0, flex: 1 }}>
                          <Text style={styles.tableName} translate={!table.name} numberOfLines={1}>{tableLabel(table, t('Стол'))}</Text>
                          <Text style={styles.tableSeats}>{table.seats} {t('мест')}</Text>
                        </View>
                      </View>
                      <View style={styles.tableActions}>
                        <TableBadge status={table.status} />
                        <IconBtn icon="qr" label="QR-код меню" onPress={() => setQrModal({ table, hallName: hall.name })} />
                        {editable ? <>
                          <IconBtn icon="edit" label="Изменить" onPress={() => setTableModal({ hall, table })} />
                          <IconBtn icon="trash" label="Удалить" danger onPress={() => requestTableDelete(table)} />
                        </> : null}
                      </View>
                    </View>
                  ))
                )
              ) : null}
            </View>
          );
        })}
      </SheetScrollView>}

      {editable && hallModal !== null ? (
        <HallModal hall={hallModal === 'new' ? null : hallModal} onClose={() => setHallModal(null)} />
      ) : null}
      {editable && hallToDelete ? <BottomSheet modal={448} visible title="Удалить зал" onClose={() => { if (!removeHall.isPending) setHallToDelete(null); }}
        footer={<View style={styles.grid2}>
          <Button title="Отмена" variant="secondary" size="lg" style={{ flex: 1 }} disabled={removeHall.isPending} onPress={() => setHallToDelete(null)} />
          <Button title="Удалить" variant="danger" size="lg" style={{ flex: 1 }} disabled={!hallDeleteConfirmed} loading={removeHall.isPending}
            onPress={() => void deleteHall()} />
        </View>}>
        <View style={{ gap: spacing.md }}>
          <Text style={styles.confirmText}>{t('Удалить зал')} «{hallToDelete.hall.name}»?</Text>
          <Field label="Введите название зала для подтверждения">
            <TextInput style={styles.input} value={hallToDelete.confirmation} editable={!removeHall.isPending} autoCorrect={false}
              onChangeText={(confirmation) => setHallToDelete({ ...hallToDelete, confirmation })} accessibilityLabel={t('Введите название зала для подтверждения')} />
          </Field>
        </View>
      </BottomSheet> : null}
      {editable && tableToDelete ? <BottomSheet modal={448} visible title="Удалить стол" onClose={() => { if (!removeTable.isPending) setTableToDelete(null); }}
        footer={<View style={styles.grid2}>
          <Button title="Отмена" variant="secondary" size="lg" style={{ flex: 1 }} disabled={removeTable.isPending} onPress={() => setTableToDelete(null)} />
          <Button title={removeTable.isPending ? 'Удаление…' : 'Удалить'} variant="danger" size="lg" style={{ flex: 1 }}
            disabled={removeTable.isPending} onPress={confirmTableDelete} />
        </View>}>
        <View style={{ gap: spacing.sm }}>
          <Text style={styles.confirmText}>
            {t('Удалить стол')} {tableToDelete.table.name ? `«${tableToDelete.table.name}»` : `№${tableToDelete.table.number}`}
            {tableToDeleteHall ? ` ${t('из зала')} «${tableToDeleteHall.name}»` : ''}?
          </Text>
          <Text style={styles.muted} translate>Стол исчезнет с кассы. История заказов сохранится.</Text>
          {removeTable.error ? <Text style={styles.error} accessibilityRole="alert">{apiError(removeTable.error)}</Text> : null}
        </View>
      </BottomSheet> : null}
      {editable && tableModal ? (
        <TableEditor hall={halls.find(({ id }) => id === tableModal.hall.id) ?? tableModal.hall} table={tableModal.table}
          copy={tableModal.copy} onClose={() => setTableModal(null)} />
      ) : null}
      {qrModal ? <TableQrModal table={qrModal.table} hallName={qrModal.hallName} onClose={() => setQrModal(null)} /> : null}
      {particles.overlay}
    </View>
  );
}

function Chevron({ expanded }: { expanded: boolean }) {
  return <View style={expanded ? styles.chevronUp : undefined}>
    <PwaIcon name="chevronDown" size={16} color={colors.textSecondary} strokeWidth={2} />
  </View>;
}

function TableBadge({ status }: { status: TableStatus }) {
  const meta =
    status === 'free'
      ? { label: 'Свободен', bg: colors.successSoft, fg: colors.success }
      : status === 'ready'
        ? { label: 'Готов', bg: colors.primarySoft, fg: colors.primary }
        : { label: 'Готовится', bg: colors.orange100, fg: colors.orange600 };
  return (
    <View style={[styles.tableBadge, { backgroundColor: meta.bg }]}>
      <Text style={[styles.tableBadgeText, { color: meta.fg }]} translate>{meta.label}</Text>
    </View>
  );
}

function HallModal({ hall, onClose }: { hall: AdminHall | null; onClose: () => void }) {
  const isEdit = !!hall;
  const { create, update } = useHallMutations();
  const push = useNotifications((s) => s.push);
  const [name, setName] = useState(hall?.name ?? '');
  const [isActive, setIsActive] = useState(hall?.isActive ?? true);
  const [display, setDisplay] = useState(hall?.useFloorPlan == null ? 'inherit' : hall.useFloorPlan ? 'map' : 'buttons');
  const [error, setError] = useState('');
  const pending = create.isPending || update.isPending;

  const onSubmit = async () => {
    setError('');
    if (!name.trim()) {
      setError('Укажите название');
      return;
    }
    try {
      const fields = { name: name.trim(), useFloorPlan: display === 'inherit' ? null : display === 'map' };
      if (hall) await update.mutateAsync({ id: hall.id, isActive, ...fields });
      else await create.mutateAsync(fields);
      push({ message: isEdit ? 'Зал обновлён' : 'Зал добавлен', type: 'success', at: new Date().toISOString() });
      onClose();
    } catch (err) {
      setError(apiError(err));
    }
  };

  return (
    <BottomSheet modal={448}
      visible
      onClose={onClose}
      title={isEdit ? 'Изменить зал' : 'Новый зал'}
      footer={<Button title={isEdit ? 'Сохранить' : 'Добавить'} size="lg" loading={pending} onPress={onSubmit} />}
    >
      <View style={{ gap: spacing.md }}>
        <Field label="Название зала">
          <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Основной зал" placeholderTextColor={colors.textLight} />
        </Field>
        <Field label="Выбор стола на кассе">
          <Select title="Выбор стола на кассе" value={display} onChange={setDisplay} disabled={pending}
            options={[{ value: 'inherit', label: 'По общей настройке' }, { value: 'map', label: 'Карта зала' }, { value: 'buttons', label: 'Обычные кнопки' }]} />
        </Field>
        {isEdit ? (
          <View style={styles.checkRow}>
            <Toggle checked={isActive} onChange={setIsActive} accessibilityLabel="Зал активен" />
            <Text style={styles.checkLabel} translate>Зал активен</Text>
          </View>
        ) : null}
        {error ? <Text style={styles.error} translate>{error}</Text> : null}
      </View>
    </BottomSheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View>
      <Text style={styles.fieldLabel} translate>{label}</Text>
      {children}
    </View>
  );
}

function IconBtn({ icon, label, onPress, danger }: { icon: 'edit' | 'trash' | 'qr'; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <FastPressable onPress={onPress} hitSlop={4} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={label}>
      <AdminIcon name={icon} size={16} color={danger ? colors.danger : colors.textMuted} />
    </FastPressable>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <Text style={styles.sumText}>
      {t(label)}: <Text style={styles.sumValue}>{value}</Text>
    </Text>
  );
}
function Sep() {
  return <Text style={styles.sumSep}>|</Text>;
}

const styles = StyleSheet.create({
  particleFrame: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  mapPage: { flex: 1, padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.md },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  segment: { flexDirection: 'row', gap: 4, padding: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white },
  segmentButton: { borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontSize: fontSize.sm, color: colors.textSecondary },
  segmentTextActive: { color: colors.white },
  dim: { opacity: 0.7 },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  modeLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 4 },
  sumText: { fontSize: fontSize.sm, color: colors.textSecondary },
  sumValue: { fontWeight: '500', color: colors.textPrimary },
  sumSep: { fontSize: fontSize.sm, color: colors.textLight },
  center: { paddingVertical: 60, alignItems: 'center' },

  hallCard: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, borderRadius: radius.md, overflow: 'hidden' },
  hallHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  hallHeadBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  hallTitleBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, minWidth: 0 },
  chevronUp: { transform: [{ rotate: '180deg' }] },
  hallName: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  hallSub: { fontSize: fontSize.xs, color: colors.textMuted },
  offBadge: { borderRadius: radius.sm, backgroundColor: colors.slate100, paddingHorizontal: 8, paddingVertical: 2 },
  offBadgeText: { fontSize: fontSize.xs, color: colors.textMuted },
  hallActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  addTableBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    paddingHorizontal: 12, height: 36, backgroundColor: colors.white },
  addTableText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  iconBtn: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },

  emptyTables: { paddingHorizontal: spacing.lg, paddingVertical: 20, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  tableRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: 12 },
  tableRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  tableLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0, flex: 1 },
  numBadge: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  numBadgeText: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  tableName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  tableSeats: { fontSize: fontSize.xs, color: colors.textMuted },
  tableActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tableBadge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  tableBadgeText: { fontSize: fontSize.xs, fontWeight: '500' },

  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  fieldLabel: { marginBottom: 6, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  grid2: { flexDirection: 'row', gap: spacing.sm },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  confirmText: { fontSize: fontSize.sm, color: colors.textPrimary },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
