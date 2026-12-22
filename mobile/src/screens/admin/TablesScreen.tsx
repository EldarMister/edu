import { View } from '@/components/themed';
import React, { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button } from '@/components/ui';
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
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { usePublicSettings } from '@/services/api/settings';
import { tableLabel } from '@/utils/floorPlan';

export type TablesView = 'list' | 'map';

/**
 * Столы и залы — порт PWA TablesPage: «Список столов» (аккордеон залов) и «Редактор столов» (карта).
 * Which one is open is chosen in the sidebar, as the PWA TABLES_NAV.
 */
export function TablesScreen({ view = 'map' }: { view?: TablesView }) {
  const t = useT();
  const focused = useIsFocused();
  const phone = useWindowDimensions().width < 640;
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
  const mapView = view !== 'list';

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

  const state = hallsQ.isLoading ? <AdminLoadingSkeleton />
    : hallsQ.isError ? <Text style={[styles.error, styles.loadError]} accessibilityRole="alert">{apiError(hallsQ.error)}</Text> : null;

  return (
    <View style={styles.particleFrame}>
      <WorkspaceHeaderCount count={o?.tablesCount} />
      {editable && !mapView && !state ? <WorkspaceHeaderActions>
        <Button title="Добавить зал" size="md" onPress={() => setHallModal('new')} />
      </WorkspaceHeaderActions> : null}
      {/* The map fills the page; only a screen too short for it (a phone on its side) scrolls. */}
      {mapView ? <SheetScrollView contentContainerStyle={styles.mapPage} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
        {state ? <View style={styles.surface}>{state}</View> : <HallFloorPlanEditor halls={halls} editable={editable} useMap={settings.data?.useFloorPlan}
          onAddHall={() => setHallModal('new')}
          onEditHall={setHallModal}
          onRemoveHall={(hall) => setHallToDelete({ hall, confirmation: '' })}
          onAdd={(hall) => setTableModal({ hall, table: null })}
          onEdit={(hall, table) => setTableModal({ hall, table })}
          onCopy={(hall, copy) => setTableModal({ hall, table: null, copy })}
          onRemove={requestTableDelete} />}
      </SheetScrollView> : <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.surface} accessibilityLabel={t('Список столов')}>
        {state ? null : <AnchoredSelectScope><View style={[styles.toolbar, phone && styles.toolbarPhone]}>
          <View style={styles.summary}>
            <Sum label="Залов" value={o?.hallsCount} />
            <Sum label="Столов" value={o?.tablesCount} />
            <Sum label="Активных" value={o?.activeTablesCount} />
            <Sum label="Занятых" value={o?.occupiedCount} />
          </View>
          <View style={[styles.modeRow, !phone && styles.modeRowWide]}>
            <Text style={styles.modeLabel} translate>На кассе по умолчанию</Text>
            <Select title="Режим залов на кассе по умолчанию" placeholder="—" style={styles.modeSelect}
              value={!settings.isSuccess ? '' : settings.data.useFloorPlan ? 'map' : 'buttons'}
              disabled={!editable || !settings.isSuccess || setMode.isPending}
              onChange={(value) => { if ((value === 'map') !== !!settings.data?.useFloorPlan) void changeMode(value === 'map'); }}
              options={[{ value: 'buttons', label: 'Обычные кнопки' }, { value: 'map', label: 'Карта зала' }]} />
          </View>
        </View></AnchoredSelectScope>}
        {!state && !halls.length ? <Text style={styles.emptyTables} translate>Залов пока нет</Text> : null}
        {state ?? halls.map((hall) => {
          const isCollapsed = collapsed.has(hall.id);
          return (
            <View key={hall.id}>
              <View style={styles.hallHead}>
                <FastPressable style={styles.hallTitleBtn} onPress={() => toggleHall(hall.id)} accessibilityRole="button" accessibilityState={{ expanded: !isCollapsed }}>
                  <Chevron expanded={!isCollapsed} />
                  <View style={{ minWidth: 0, flex: 1 }}>
                    <Text style={styles.hallName} numberOfLines={1}>{hall.name}</Text>
                    <Text style={styles.hallSub}>{hall.tables.length} {t('столов')}{hall.useFloorPlan == null ? '' : ` · ${t(hall.useFloorPlan ? 'Карта зала' : 'Обычные кнопки')}`}</Text>
                  </View>
                </FastPressable>
                {!hall.isActive ? <View style={styles.offBadge}><Text style={styles.offBadgeText} translate>отключён</Text></View> : null}
                {editable ? <View style={styles.hallActions}>
                  <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить стол')} · ${hall.name}`}
                    onPress={() => setTableModal({ hall, table: null })} style={styles.addTableBtn}>
                    <AdminIcon name="plus" size={18} color={colors.primary} />
                    <Text style={styles.addTableText} translate>Стол</Text>
                  </FastPressable>
                  <RowActions>
                    <RowActionButton kind="edit" label={`${t('Изменить зал')} · ${hall.name}`} onPress={() => setHallModal(hall)} />
                    <RowActionsMenu label={`${t('Другие действия')}: ${hall.name}`}
                      actions={[{ label: 'Удалить', danger: true, onAction: () => setHallToDelete({ hall, confirmation: '' }) }]} />
                  </RowActions>
                </View> : null}
              </View>

              {!isCollapsed ? (
                hall.tables.length === 0 ? (
                  <Text style={styles.emptyTables} translate>В зале пока нет столов</Text>
                ) : (
                  hall.tables.map((table) => (
                    <View key={table.id} ref={(row) => particles.register(table.id, row)} collapsable={false}
                      style={[styles.tableRow, phone && styles.tableRowPhone]}>
                      <View style={styles.tableLeft}>
                        <View style={styles.numBadge}><Text style={styles.numBadgeText}>{table.number}</Text></View>
                        <View style={{ minWidth: 0, flex: 1 }}>
                          <Text style={styles.tableName} translate={!table.name} numberOfLines={1}>{tableLabel(table, t('Стол'))}</Text>
                          <Text style={styles.tableSeats}>{table.seats} {t('мест')}</Text>
                        </View>
                      </View>
                      <View style={styles.tableActions}>
                        <TableBadge status={table.status} />
                        <FastPressable onPress={() => setQrModal({ table, hallName: hall.name })} hitSlop={2} style={styles.iconBtn}
                          accessibilityRole="button" accessibilityLabel={`${t('QR-код меню')} · ${tableLabel(table, t('Стол'))}`}>
                          <AdminIcon name="qr" size={20} color={colors.textSecondary} />
                        </FastPressable>
                        {editable ? <>
                          <RowActionButton kind="edit" label={`${t('Изменить')}: ${tableLabel(table, t('Стол'))}`} onPress={() => setTableModal({ hall, table })} />
                          <RowActionsMenu label={`${t('Другие действия')}: ${tableLabel(table, t('Стол'))}`}
                            actions={[{ label: 'Удалить', danger: true, onAction: () => requestTableDelete(table) }]} />
                        </> : null}
                      </View>
                    </View>
                  ))
                )
              ) : null}
            </View>
          );
        })}
        </View>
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
          <FormCheckbox checked={isActive} onChange={setIsActive} accessibilityLabel="Зал активен" gap={10} style={styles.checkRow}>
            <Text style={styles.checkLabel} translate>Зал активен</Text>
          </FormCheckbox>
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

function Sum({ label, value }: { label: string; value?: number }) {
  const t = useT();
  return (
    <Text style={styles.sumText}>
      {t(label)}: <Text style={styles.sumValue}>{value ?? '—'}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  particleFrame: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 20 },
  mapPage: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  // PWA .poster-register-surface: one white sheet, rounded at the top, without a frame.
  surface: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  loadError: { padding: spacing.lg },
  toolbar: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  toolbarPhone: { padding: spacing.md },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  modeRowWide: { marginLeft: 'auto' },
  modeLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  modeSelect: { width: 172, height: 36 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: 4 },
  sumText: { fontSize: fontSize.sm, color: colors.textMuted },
  sumValue: { fontWeight: '600', color: colors.textPrimary },

  hallHead: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.md, paddingVertical: 6,
    borderTopWidth: 1, borderTopColor: colors.border },
  hallTitleBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: spacing.md, flex: 1, minWidth: 0 },
  chevronUp: { transform: [{ rotate: '180deg' }] },
  hallName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  hallSub: { fontSize: fontSize.xs, color: colors.textMuted },
  offBadge: { borderRadius: 2, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 1 },
  offBadgeText: { fontSize: fontSize.xs, color: colors.textMuted },
  hallActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  addTableBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.sm, paddingHorizontal: 8, height: 36 },
  addTableText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  iconBtn: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },

  emptyTables: { paddingHorizontal: spacing.lg, paddingVertical: 20, borderTopWidth: 1, borderTopColor: colors.border, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  tableRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingLeft: 44, paddingRight: spacing.md,
    paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border },
  tableRowPhone: { paddingLeft: spacing.lg },
  tableLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0, flex: 1 },
  numBadge: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  numBadgeText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  tableName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  tableSeats: { fontSize: fontSize.xs, color: colors.textMuted },
  tableActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tableBadge: { marginRight: spacing.sm, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  tableBadgeText: { fontSize: fontSize.xs, fontWeight: '500' },

  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  fieldLabel: { marginBottom: 6, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  grid2: { flexDirection: 'row', gap: spacing.sm },
  checkRow: { minHeight: 36 },
  checkLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  confirmText: { fontSize: fontSize.sm, color: colors.textPrimary },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
