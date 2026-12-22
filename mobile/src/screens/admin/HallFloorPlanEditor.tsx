import React, { useRef, useState } from 'react';
import { PanResponder, StyleSheet, useWindowDimensions, type ViewInstance as NativeView, type ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BrandLogo } from '@/components/BrandLogo';
import { FastPressable } from '@/components/FastPressable';
import { FloorPlanCanvas } from '@/components/FloorPlanCanvas';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { Button } from '@/components/ui';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useFloorPlanMutations, type AdminHall, type AdminTableItem } from '@/services/api/admin';
import { WaiterTablesGrid } from '@/screens/waiter/WaiterTablesGrid';
import { TableActionsButton } from '@/screens/waiter/TableActionsButton';
import { WaiterTabBar } from '@/navigation/WaiterTabBar';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { colors, spacing, useThemedStyle } from '@/theme';
import type { FloorPlanTable, Hall } from '@/types';
import {
  dropWidePlan, fitFloorMap, hasWidePlan, layoutFloorTables, PHONE_FRAME, placeWideTable, shiftFloorTable, tableLabel, WIDE_FRAME, wideFloorTables,
} from '@/utils/floorPlan';
import { AdminIcon } from './adminIcons';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { WorkspaceHeaderActions } from './WorkspaceHeader';

// A tap (or a finger wobble) must not nudge the table: movement starts only after this distance.
const DRAG_THRESHOLD_PX = 8;
/** The preview is drawn at a real phone viewport so the waiter's layout matches a phone (PWA HALL_PREVIEW_VIEWPORT). */
const PREVIEW_VIEWPORT = { width: 390, height: 844 };
const PREVIEW_SCALE = 0.68;
/** PWA HallPreviewScreen renders BottomNav on «Столы»; here the real tab bar gets a static, inert navigation state. */
const PREVIEW_TABS = (['Tables', 'Menu', 'Orders', 'Profile'] as const).map((name) => ({ key: 'preview-' + name, name }));
const PREVIEW_TAB_BAR = {
  state: { index: 0, key: 'preview', routeNames: PREVIEW_TABS.map(({ name }) => name), routes: PREVIEW_TABS, type: 'tab', stale: false, history: [] },
  descriptors: Object.fromEntries(PREVIEW_TABS.map(({ key, name }) => [key, { options: {
    title: { Tables: 'Столы', Menu: 'Меню', Orders: 'Заказы', Profile: 'Профиль' }[name],
  } }])),
  navigation: { emit: () => ({ defaultPrevented: true }), navigate: () => undefined },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
} as unknown as BottomTabBarProps;
const noopRoute = () => undefined;

type Draft = { hallId: string; version: number; tables: FloorPlanTable[] };

/** Port of PWA components/HallFloorPlanEditor.tsx: halls list, the map with drag/resize, and a live phone preview. */
export function HallFloorPlanEditor({ halls, editable, useMap, onAddHall, onEditHall, onRemoveHall, onAdd, onEdit, onCopy, onRemove, onDirtyChange }: {
  halls: AdminHall[];
  editable: boolean;
  /** Register default (map or buttons); a hall's own setting wins, exactly as for waiters. */
  useMap?: boolean;
  onAddHall: () => void;
  onEditHall: (hall: AdminHall) => void;
  onRemoveHall: (hall: AdminHall) => void;
  onAdd: (hall: AdminHall) => void;
  onEdit: (hall: AdminHall, table: AdminTableItem) => void;
  onCopy: (hall: AdminHall, table: AdminTableItem) => void;
  onRemove: (table: AdminTableItem, onRemoved?: () => void) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useT();
  const { width: screenWidth } = useWindowDimensions();
  const wide = screenWidth >= 768;
  const withPreview = screenWidth >= 1280;
  const surface = useThemedStyle(styles.editor);
  const [hallId, setHallId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  // The size of the map area: the whole hall is drawn inside it, without scrolling.
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [error, setError] = useState('');
  // The hall has two plans: the tall one of a waiter's phone and the landscape one of the register.
  const [mode, setMode] = useState<'phone' | 'wide'>('phone');
  const wideMode = mode === 'wide';
  const frame = wideMode ? WIDE_FRAME : PHONE_FRAME;
  const { save } = useFloorPlanMutations();
  const particles = useDeletionParticles();
  const hall = halls.find(({ id }) => id === hallId) ?? halls[0];
  const activeDraft = draft?.hallId === hall?.id ? draft : null;
  // PWA HallFloorPlanEditor: an unsaved layout blocks leaving the page through the shared guard.
  const { markSaved } = useEditorDirty(!!draft);
  const placements = hall ? layoutFloorTables(hall.tables, activeDraft?.tables ?? hall.floorPlan) : [];
  // What the canvas shows and moves: the tables in the frame of the chosen plan.
  const shown = wideMode ? wideFloorTables(placements) : placements;
  const hasWide = hasWidePlan(placements);
  const map = fitFloorMap(placements, area, wideMode);
  const tablesById = new Map(hall?.tables.map((table) => [table.id, table]));
  const canDiscard = editable && !save.isPending;
  const canEdit = canDiscard && (!draft || !!activeDraft);
  // Record actions stay available with unsaved layout changes: the layout is saved first.
  const canChangeRecords = canEdit;
  const selectedPlacement = placements.find(({ tableId }) => tableId === selectedId);
  const selectedTable = selectedPlacement && tablesById.get(selectedPlacement.tableId);
  const selectedTitle = selectedPlacement && selectedTable ? selectedPlacement.label?.trim() || tableLabel(selectedTable) : '';

  React.useEffect(() => { onDirtyChange?.(!!draft); }, [draft, onDirtyChange]);
  React.useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // What a waiter's phone gets for these halls, with this hall's unsaved layout applied.
  const previewHalls: Hall[] = hall ? halls.filter((entry) => entry.isActive || entry.id === hall.id).map((entry) => ({
    id: entry.id,
    name: entry.name,
    useFloorPlan: entry.useFloorPlan,
    floorPlan: entry.id === hall.id ? placements : entry.floorPlan,
    tables: entry.tables.filter((table) => table.isActive)
      .map(({ id, number, name, seats, status, hallId: tableHallId }) => ({ id, number, name, seats, status, hallId: tableHallId })),
  })) : [];

  async function afterSave(action: () => void) {
    if (!canChangeRecords) return;
    if (activeDraft && !await submit()) return;
    action();
  }

  function chooseHall(id: string) {
    setHallId(id);
    setSelectedId('');
    setError('');
  }

  function change(table: FloorPlanTable, patch: Partial<FloorPlanTable>) {
    if (!hall || !canEdit) return;
    setError('');
    setDraft((current) => {
      const existing = current?.hallId === hall.id ? current : null;
      const tables = layoutFloorTables(hall.tables, existing?.tables ?? hall.floorPlan);
      const target = (wideMode ? wideFloorTables(tables) : tables).find(({ tableId }) => tableId === table.tableId);
      if (!target || Object.entries(patch).every(([key, value]) => target[key as keyof FloorPlanTable] === value)) return current;
      return {
        hallId: hall.id,
        version: existing?.version ?? hall.floorPlanVersion ?? 0,
        tables: wideMode ? placeWideTable(tables, table.tableId, patch)
          : tables.map((item) => item.tableId === table.tableId ? { ...item, ...patch } : item),
      };
    });
  }

  /** «Как на телефоне»: back to the phone plan stretched over the register. */
  function dropWide() {
    if (!hall || !canEdit) return;
    setError('');
    setDraft((current) => {
      const existing = current?.hallId === hall.id ? current : null;
      return { hallId: hall.id, version: existing?.version ?? hall.floorPlanVersion ?? 0,
        tables: dropWidePlan(layoutFloorTables(hall.tables, existing?.tables ?? hall.floorPlan)) };
    });
  }

  async function submit() {
    if (!activeDraft || !canEdit) return false;
    try {
      setError('');
      await save.mutateAsync({ id: activeDraft.hallId, version: activeDraft.version, tables: placements });
      markSaved();
      setDraft(null);
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    }
  }

  const hallActions = (entry: AdminHall) => <RowActions>
    <RowActionButton kind="edit" label={`${t('Изменить зал')} · ${entry.name}`} disabled={!canChangeRecords}
      onPress={() => void afterSave(() => onEditHall(entry))} />
    <RowActionsMenu label={`${t('Другие действия')}: ${entry.name}`} disabled={!canChangeRecords}
      actions={[{ label: 'Удалить', danger: true, onAction: () => void afterSave(() => onRemoveHall(entry)) }]} />
  </RowActions>;
  const removeSelected = (table: AdminTableItem) => void afterSave(() => onRemove(table, particles.capture(table.id)));

  const hallList = <View style={[styles.aside, wide ? styles.asideWide : styles.asideNarrow, withPreview && styles.asideDesktop]}>
    {wide ? <View style={styles.bar}><Text style={styles.barHeading} translate>Залы</Text></View> : null}
    {/* Phones: a swipeable row of hall chips. Wider screens: a vertical list. */}
    <ScrollView horizontal={!wide} showsHorizontalScrollIndicator={false} style={wide ? styles.hallScroll : undefined}
      contentContainerStyle={wide ? styles.hallColumn : styles.hallRow}>
      {halls.map((entry) => {
        const current = entry.id === hall?.id;
        return <View key={entry.id} style={[styles.hallChip, wide && styles.hallChipWide, current && (wide ? styles.hallRowCurrent : styles.hallChipCurrent)]}>
          <FastPressable style={[styles.hallChipButton, wide && styles.hallChipButtonWide]} disabled={!!draft}
            accessibilityRole="button" accessibilityState={{ selected: current, disabled: !!draft }} onPress={() => chooseHall(entry.id)}>
            <Text style={[styles.hallChipName, !entry.isActive && styles.muted, current && styles.hallNameCurrent]} numberOfLines={1}>{entry.name}</Text>
            <Text style={styles.hallChipMeta}>{t('Столов')}: {entry.tables.length}{entry.isActive ? '' : ` · ${t('отключён')}`}</Text>
          </FastPressable>
          {editable && wide ? hallActions(entry) : null}
        </View>;
      })}
      {!halls.length ? <Text style={[styles.muted, styles.emptyHalls]} translate>Залов пока нет</Text> : null}
    </ScrollView>
  </View>;

  return <View style={[surface, wide && styles.editorWide]} accessibilityLabel={t('Редактор столов')}>
    {/* Adding is in the page header, as on the warehouse and finance pages. */}
    {editable ? <WorkspaceHeaderActions>
      <FastPressable accessibilityRole="button" accessibilityLabel="Добавить зал" disabled={!canChangeRecords} onPress={() => void afterSave(onAddHall)}
        style={[styles.addHall, !canChangeRecords && styles.disabled]}>
        <AdminIcon name="plus" size={18} color={colors.primary} />
        <Text style={styles.addHallText} translate>Добавить зал</Text>
      </FastPressable>
      {hall ? <Button title="Добавить стол" size="md" disabled={!canChangeRecords} onPress={() => void afterSave(() => onAdd(hall))} /> : null}
    </WorkspaceHeaderActions> : null}
    {hallList}
    <View style={[styles.main, wide && styles.mainWide]}>
      <View style={[styles.bar, !wide && styles.barNarrow]}>
        <Text style={styles.barTitle} numberOfLines={1}>{hall ? hall.name : t('План зала')}</Text>
        {hall && screenWidth >= 420 ? <Text style={styles.barCount}>{t('Столов')}: {hall.tables.length}</Text> : null}
        {hall ? <View style={styles.modes} accessibilityLabel={t('Карта для устройства')}>
          {(['phone', 'wide'] as const).map((key, index) => <FastPressable key={key} accessibilityRole="button"
            accessibilityState={{ selected: mode === key }} onPress={() => setMode(key)}
            style={[styles.mode, !wide && styles.modeNarrow, index > 0 && styles.modeNext, mode === key && styles.modeActive]}>
            <Text style={[styles.modeText, mode === key && styles.modeTextActive]} translate>{key === 'phone' ? 'Телефон' : 'Касса и планшет'}</Text>
          </FastPressable>)}
        </View> : null}
        {editable && hall && !wide ? <View style={styles.inlineActions}>{hallActions(hall)}</View> : null}
      </View>
      {hall ? <>
        <View style={[styles.workarea, !wide && styles.workareaNarrow]}>
          <View style={styles.mapArea} onLayout={({ nativeEvent: { layout: { width, height } } }) =>
            setArea((current) => current?.width === width && current.height === height ? current : { width, height })}>
            <FastPressable style={[styles.map, map.width ? { width: map.width } : undefined]} onPress={() => setSelectedId('')} accessible={false}>
                <FloorPlanCanvas editor placements={shown} columns={map.columns} fixedRows={map.rows} renderTable={(table, style, unit) => {
                  const item = tablesById.get(table.tableId);
                  if (!item) return null;
                  const title = table.label?.trim() || tableLabel(item);
                  return <MapTable key={table.tableId} sourceRef={(view) => particles.register(table.tableId, view)} table={table}
                    style={style} unit={unit} title={title} seats={item.seats} selected={table.tableId === selectedId}
                    editable={canEdit} compact={!wide}
                    tools={editable && wide ? <View style={styles.tools}>
                      <IconButton icon="copy" label={`${t('Копировать стол')} · ${title}`} disabled={!canChangeRecords}
                        onPress={() => void afterSave(() => onCopy(hall, item))} />
                      <IconButton icon="edit" label={`${t('Изменить стол')} · ${title}`} disabled={!canChangeRecords}
                        onPress={() => void afterSave(() => onEdit(hall, item))} />
                      <IconButton icon="trash" label={`${t('Удалить стол')} · ${title}`} disabled={!canChangeRecords}
                        onPress={() => removeSelected(item)} />
                    </View> : null}
                    onSelect={() => setSelectedId(table.tableId)} onOpen={() => void afterSave(() => onEdit(hall, item))}
                    onMove={(original, dx, dy, resize) => change(table, shiftFloorTable(original, dx, dy, resize, frame))} />;
                }} />
              {!placements.length ? <Text style={styles.emptyMap} translate>В зале пока нет столов</Text> : null}
            </FastPressable>
          </View>
          {particles.overlay}
        </View>
        {editable && selectedTable && !wide ? <Animated.View entering={FadeInDown.duration(220)} style={styles.selection}
          accessibilityLabel={`${t('Стол')} · ${selectedTitle}`}>
          <Text style={styles.selectionTitle} numberOfLines={1}>{selectedTitle}<Text style={styles.selectionSeats}>  {selectedTable.seats} {t('мест')}</Text></Text>
          <SelectionAction icon="copy" title="Копия" disabled={!canChangeRecords} onPress={() => void afterSave(() => onCopy(hall, selectedTable))} />
          <SelectionAction icon="edit" title="Изменить" disabled={!canChangeRecords} onPress={() => void afterSave(() => onEdit(hall, selectedTable))} />
          <SelectionAction icon="trash" danger label={`${t('Удалить стол')} · ${selectedTitle}`} disabled={!canChangeRecords}
            onPress={() => removeSelected(selectedTable)} />
        </Animated.View> : null}
        {editable ? <View style={styles.footer}>
          {/* Buttons on the left and the main one first; the note takes what they leave, so the map keeps its size. */}
          {draft ? <>
            <Button title={save.isPending ? 'Сохранение…' : 'Сохранить карту'} size="md" disabled={!activeDraft || !canEdit} onPress={() => void submit()} />
            <Button title="Отменить правки" variant="secondary" size="md" disabled={!canDiscard} onPress={() => { setDraft(null); setError(''); }} />
          </> : null}
          {wideMode && hasWide ? <Button title="Как на телефоне" variant="secondary" size="md" disabled={!canEdit} onPress={dropWide} /> : null}
          <Text style={styles.status} accessibilityLiveRegion="polite" numberOfLines={1} translate>
            {draft ? 'Не сохранено' : wideMode && !hasWide ? 'Касса показывает карту телефона. Передвиньте стол, чтобы нарисовать свою'
              : hall.floorPlanVersion ? 'Карта сохранена' : 'Автоматическая раскладка'}
          </Text>
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </View> : null}
      </> : <Text style={styles.noHall} translate>Добавьте зал, чтобы составить карту</Text>}
      {!hall && draft ? <View style={styles.footer}>
        <Button title="Отменить правки" variant="secondary" size="md" disabled={!canDiscard} onPress={() => { setDraft(null); setError(''); }} />
        <Text style={styles.status} numberOfLines={1} translate>Зал больше недоступен</Text>
      </View> : null}
    </View>
    {withPreview && !wideMode ? hall ? <HallPhonePreview halls={previewHalls} hallId={hall.id} selectedTableId={selectedId || null} useMap={useMap}
      onSelect={setSelectedId} onSelectHall={(id) => { if (!draft) chooseHall(id); }} /> : <View style={styles.previewEmpty} /> : null}
  </View>;
}

function HallPhonePreview({ halls, hallId, selectedTableId, useMap, onSelect, onSelectHall }: {
  halls: Hall[];
  hallId: string;
  selectedTableId: string | null;
  useMap?: boolean;
  onSelect: (id: string) => void;
  onSelectHall: (id: string) => void;
}) {
  const t = useT();
  const { width, height } = PREVIEW_VIEWPORT;
  // PWA scrolls the editor container, so on a short landscape screen the whole phone, tab bar included, stays reachable.
  return <ScrollView style={styles.preview} contentContainerStyle={styles.previewContent} accessibilityLabel={t('Предпросмотр на телефоне')}>
    <Text style={styles.previewTitle} translate>Предпросмотр на телефоне</Text>
    <View style={styles.phoneFrame}>
      <View style={[styles.phoneScreen, { width: width * PREVIEW_SCALE, height: height * PREVIEW_SCALE }]}
        accessibilityLabel={t('Экран официанта на телефоне')}>
        <View style={{ position: 'absolute', width, height, left: -(width - width * PREVIEW_SCALE) / 2,
          top: -(height - height * PREVIEW_SCALE) / 2, transform: [{ scale: PREVIEW_SCALE }] }}>
          <View style={styles.previewHeader}>
            <BrandLogo />
            {/* PWA HallPreviewScreen: the waiter's header, the pencil beside the connection dot. */}
            <View style={styles.previewStatus}>
              <TableActionsButton disabled />
              <View style={styles.previewOnline} />
            </View>
          </View>
          <View style={styles.previewPanel}>
            <WaiterTablesGrid fitScreen halls={halls} hallId={hallId} selectedTableId={selectedTableId} useMap={useMap}
              onSelect={(table) => onSelect(table.id)} onHallChange={onSelectHall} />
          </View>
          <View pointerEvents="none">
            <WaiterTabBar {...PREVIEW_TAB_BAR} ordersCount={0} onActiveRouteChange={noopRoute} />
          </View>
        </View>
      </View>
    </View>
  </ScrollView>;
}

function IconButton({ icon, label, disabled, onPress }: { icon: 'edit' | 'trash' | 'copy'; label: string; disabled?: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    hitSlop={4} style={[styles.iconButton, disabled && styles.disabled]}>
    <AdminIcon name={icon} size={16} color={colors.textSecondary} />
  </FastPressable>;
}

function SelectionAction({ icon, title, label, danger, disabled, onPress }: {
  icon: 'edit' | 'trash' | 'copy'; title?: string; label?: string; danger?: boolean; disabled?: boolean; onPress: () => void;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label ?? title} disabled={disabled} onPress={onPress}
    style={[styles.selectionAction, disabled && styles.disabled]}>
    <AdminIcon name={icon} size={16} color={danger ? colors.danger : colors.textPrimary} />
    {title ? <Text style={styles.selectionActionText} translate>{title}</Text> : null}
  </FastPressable>;
}

function MapTable({ sourceRef, table, style, unit, title, seats, selected, editable, compact, tools, onSelect, onOpen, onMove }: {
  sourceRef: (view: NativeView | null) => void;
  table: FloorPlanTable; style: ViewStyle; unit: number; title: string; seats: number; selected: boolean; editable: boolean; compact: boolean;
  tools: React.ReactNode;
  onSelect: () => void; onOpen: () => void;
  onMove: (original: FloorPlanTable, dx: number, dy: number, resize: boolean) => void;
}) {
  const t = useT();
  const current = useRef({ table, unit, editable, onSelect, onMove });
  current.current = { table, unit, editable, onSelect, onMove };
  // The table and the cell at the start of the drag: a hall growing taller shrinks the map under the finger.
  const original = useRef({ table, unit });
  const lastTap = useRef(0);
  const makePan = (resize: boolean) => PanResponder.create({
    onStartShouldSetPanResponder: () => resize && current.current.editable,
    onMoveShouldSetPanResponder: (_event, gesture) => current.current.editable && (resize || Math.hypot(gesture.dx, gesture.dy) >= DRAG_THRESHOLD_PX),
    onPanResponderGrant: () => {
      original.current = { table: current.current.table, unit: current.current.unit };
      current.current.onSelect();
    },
    onPanResponderMove: (_event, { dx, dy }) => {
      const { table: from, unit: cell } = original.current;
      if (cell > 0) current.current.onMove(from, Math.round(dx / cell), Math.round(dy / cell), resize);
    },
    onPanResponderTerminationRequest: () => false,
  });
  const drag = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  const resize = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  drag.current ??= makePan(false);
  resize.current ??= makePan(true);
  const actions = [{ name: 'moveLeft', label: 'Влево' }, { name: 'moveRight', label: 'Вправо' },
    { name: 'moveUp', label: 'Вверх' }, { name: 'moveDown', label: 'Вниз' }];
  const directions = { moveLeft: [-1, 0], moveRight: [1, 0], moveUp: [0, -1], moveDown: [0, 1] } as const;

  return <View ref={sourceRef} collapsable={false} style={[styles.table, style, selected && styles.tableSelected]}>
    <View style={StyleSheet.absoluteFill} {...drag.current.panHandlers}>
      <FastPressable style={[styles.tableTouch, compact && styles.tableTouchCompact]} accessibilityRole="button" accessibilityLabel={title}
        accessibilityState={{ selected }} accessibilityActions={editable ? actions : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          const direction = directions[nativeEvent.actionName as keyof typeof directions];
          if (editable && direction) onMove(table, direction[0], direction[1], false);
        }}
        onPress={() => {
          const now = Date.now();
          if (selected && now - lastTap.current < 320) onOpen();
          lastTap.current = now;
          onSelect();
        }}>
        <Text style={[styles.tableSeats, compact && styles.tableSeatsCompact]} numberOfLines={1}>{seats} {t('мест')}</Text>
        <Text style={[styles.tableTitle, compact && styles.tableTitleCompact]} numberOfLines={1}>{title}</Text>
      </FastPressable>
    </View>
    {selected ? tools : null}
    {selected && editable ? <View style={[styles.resize, compact && styles.resizeCompact]} {...resize.current.panHandlers}>
      <View style={styles.resizeTouch} accessible accessibilityLabel={`${t('Изменить размер')} · ${title}`} accessibilityActions={actions}
        onAccessibilityAction={({ nativeEvent }) => {
          const direction = directions[nativeEvent.actionName as keyof typeof directions];
          if (direction) onMove(table, direction[0], direction[1], true);
        }}>
        <Text style={[styles.resizeText, compact && styles.resizeTextCompact]}>↘</Text>
      </View>
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  // PWA .poster-register-surface: one white sheet, rounded at the top, without a frame.
  editor: { flex: 1, minHeight: 480, borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: colors.card, overflow: 'hidden' },
  editorWide: { flexDirection: 'row' },
  aside: { minWidth: 0 },
  asideNarrow: { borderBottomWidth: 1, borderBottomColor: colors.border },
  asideWide: { width: 240, borderRightWidth: 1, borderRightColor: colors.border },
  asideDesktop: { width: 256 },
  bar: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  barNarrow: { paddingHorizontal: 12 },
  barHeading: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  barTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, flexShrink: 1, minWidth: 0 },
  barCount: { flexShrink: 0, fontSize: 14, color: colors.textMuted },
  addHall: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 8 },
  addHallText: { fontSize: 14, fontWeight: '500', color: colors.primary },
  hallScroll: { flex: 1 },
  hallRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  hallColumn: { paddingBottom: 8 },
  hallChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  hallChipWide: { minHeight: 52, paddingRight: 8, borderRadius: 0, borderWidth: 0, borderBottomWidth: 1 },
  hallChipCurrent: { borderColor: 'rgba(0, 91, 255, 0.45)', backgroundColor: colors.primarySoft },
  hallRowCurrent: { backgroundColor: colors.primarySoft },
  hallChipButton: { minWidth: 0, paddingHorizontal: 12, paddingVertical: 6 },
  hallChipButtonWide: { flex: 1, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 },
  hallChipName: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  hallNameCurrent: { color: colors.primary },
  hallChipMeta: { fontSize: 12, color: colors.textMuted },
  emptyHalls: { paddingHorizontal: 4, paddingVertical: 8 },
  main: { flex: 1, minWidth: 0, minHeight: 0 },
  mainWide: { minHeight: 0 },
  inlineActions: { flexShrink: 0 },
  workarea: { flex: 1, minHeight: 0, padding: 12, backgroundColor: colors.background },
  workareaNarrow: { padding: 8 },
  mapArea: { flex: 1, minHeight: 0 },
  map: { width: '100%', alignSelf: 'center' },
  // PWA .hall-editor-modes: a bordered two-button switch, the pressed one primary.
  modes: { flexDirection: 'row', flexShrink: 0, marginLeft: 'auto', overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  mode: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12 },
  modeNarrow: { paddingHorizontal: 8 },
  modeNext: { borderLeftWidth: 1, borderLeftColor: colors.border },
  modeActive: { backgroundColor: colors.primary },
  modeText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  modeTextActive: { color: colors.white },
  emptyMap: { position: 'absolute', left: 24, right: 24, top: 36, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  table: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
    shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tableSelected: { borderColor: '#397EFF', backgroundColor: 'rgba(0, 91, 255, 0.09)', zIndex: 2 },
  tableTouch: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 },
  tableTouchCompact: { gap: 0, paddingHorizontal: 2 },
  tableSeats: { fontSize: 12, color: colors.textMuted },
  tableSeatsCompact: { fontSize: 10 },
  tableTitle: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, maxWidth: '100%' },
  tableTitleCompact: { fontSize: 12 },
  tools: { position: 'absolute', top: 4, alignSelf: 'center', zIndex: 3, flexDirection: 'row', gap: 1, padding: 2, borderWidth: 1,
    borderColor: colors.border, borderRadius: 9, backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  iconButton: { width: 28, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  resize: { position: 'absolute', right: 0, bottom: 0, width: 28, height: 28 },
  resizeCompact: { width: 20, height: 20, right: -6, bottom: -6 },
  resizeTouch: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1,
    borderColor: 'rgba(0, 91, 255, 0.3)', backgroundColor: colors.card },
  resizeText: { color: colors.primary, fontSize: 14 },
  resizeTextCompact: { fontSize: 11 },
  selection: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8,
    borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  selectionTitle: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  selectionSeats: { fontWeight: '400', color: colors.textMuted },
  selectionAction: { minWidth: 40, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 10 },
  selectionActionText: { fontSize: 13, fontWeight: '500', color: colors.textPrimary },
  footer: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 8,
    paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  status: { flex: 1, minWidth: 0, fontSize: 14, color: colors.textMuted },
  error: { width: '100%', fontSize: 14, color: colors.danger },
  noHall: { flex: 1, minHeight: 256, textAlign: 'center', textAlignVertical: 'center', paddingHorizontal: 16, paddingVertical: 96,
    fontSize: 14, color: colors.textMuted },
  muted: { color: colors.textMuted },
  preview: { width: 320, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: colors.border },
  previewContent: { alignItems: 'center', gap: 12, padding: 16, paddingBottom: 32 },
  previewEmpty: { width: 320, borderLeftWidth: 1, borderLeftColor: colors.border },
  previewTitle: { alignSelf: 'flex-start', fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  phoneFrame: { padding: 9, borderRadius: 40, backgroundColor: '#0B0B0D', borderWidth: 2, borderColor: colors.border,
    shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 20, shadowOffset: { width: 0, height: 18 }, elevation: 12 },
  previewPanel: { flex: 1, backgroundColor: colors.white, paddingHorizontal: spacing.sm, paddingTop: 4 },
  phoneScreen: { overflow: 'hidden', borderRadius: 31, backgroundColor: colors.background },
  previewHeader: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 8, paddingRight: 16,
    borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.white },
  previewStatus: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  previewOnline: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
});
