import React, { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, type ScrollViewInstance, type ViewStyle } from 'react-native';
import { RefreshControl, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { FloorPlanCanvas } from '@/components/FloorPlanCanvas';
import { SlidingTabs, type EdgeScroller } from '@/components/SlidingTabs';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';
import { Loading } from '@/components/ui';
import { SplashHold } from '@/features/splash/SplashHold';
import { colors, fontSize, softShadow, spacing, waiterLayout } from '@/theme';
import { TABLE_STATUS, isForeignTable, waiterTableStatus } from '@/theme/status';
import { useAuth } from '@/store/auth';
import { useSeesAllOrders } from '@/hooks/useTerminalRoles';
import { tableGridLayout } from '@/lib/layout';
import { layoutFloorTables, tableLabel } from '@/utils/floorPlan';
import type { Hall, TableItem, TableStatus } from '@/types';

const LEGEND: TableStatus[] = ['free', 'occupied', 'accepted', 'ready', 'waiting_payment'];

/**
 * Порт PWA TablesGrid: вкладки залов (+ действие справа, например «Доставка»),
 * сетка столов или карта зала и легенда статусов. Без навигации — используется
 * экраном «Столы» и может показываться в превью редактора зала.
 */
export function WaiterTablesGrid({
  halls,
  selectedTableId,
  onSelect,
  useMap = false,
  trailingAction,
  hallId: controlledHallId,
  onHallChange,
  loading = false,
  refreshing,
  onRefresh,
  fitScreen = false,
}: {
  halls: Hall[];
  selectedTableId: string | null;
  onSelect: (table: TableItem, hall: Hall) => void;
  useMap?: boolean;
  trailingAction?: ReactNode;
  /** Optional controlled hall (floor editor phone preview). */
  hallId?: string;
  onHallChange?: (hallId: string) => void;
  loading?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** The tables screen: the whole map fits the area it is given. A sheet has no height of its own, so the map scrolls. */
  fitScreen?: boolean;
}) {
  // Other roles (the floor editor's preview) see every stage; a waiter sees others' tables only as taken.
  const waiterId = useAuth((state) => (state.user?.role === 'WAITER' ? state.user.id : null));
  // The till's cashier sees every table at its real stage and opens any of them (PWA useTableViewer).
  const viewerId = useSeesAllOrders() ? null : waiterId;
  const [ownHallId, setOwnHallId] = React.useState(() => halls.find((hall) =>
    hall.tables.some(({ id }) => id === selectedTableId))?.id ?? halls[0]?.id ?? '');
  const hallId = controlledHallId ?? ownHallId;
  const setHallId = (id: string) => {
    onHallChange?.(id);
    if (controlledHallId === undefined) setOwnHallId(id);
  };
  const hall = halls.find((h) => h.id === hallId) ?? halls[0];
  // A long swipe across the tables: left to right is the next hall, right to left the previous one.
  const swipeHall = (direction: 1 | -1) => {
    const next = swipeTarget(halls.map((h) => h.id), hall?.id, direction);
    if (next) setHallId(next);
  };
  // The hall row scrolls when there are many halls; a hall chosen by a swipe is brought into view.
  const hallScroll = React.useRef<ScrollViewInstance>(null);
  const hallView = React.useRef<{ x: number; width: number; content?: number }>({ x: 0, width: 0 });
  const revealHall = React.useCallback(({ left, width }: { left: number; width: number }) => {
    const view = hallView.current;
    if (!view.width) return;
    const margin = spacing.lg;
    if (left - margin < view.x) hallScroll.current?.scrollTo({ x: Math.max(0, left - margin), animated: true });
    else if (left + width + margin > view.x + view.width) hallScroll.current?.scrollTo({ x: left + width + margin - view.width, animated: true });
  }, []);
  const [gridSize, setGridSize] = React.useState({ width: 0, height: 0 });
  const tables = React.useMemo(() => hall?.tables ?? [], [hall?.tables]);
  const showFloorPlan = hall?.useFloorPlan ?? useMap;
  const placements = React.useMemo(() => showFloorPlan ? layoutFloorTables(tables, hall?.floorPlan) : [],
    [hall?.floorPlan, showFloorPlan, tables]);
  const tablesById = React.useMemo(() => new Map(tables.map((table) => [table.id, table])), [tables]);
  const tableLayout = React.useMemo(
    () => tableGridLayout(tables.length, gridSize.width || 340, gridSize.height || 420, spacing.md),
    [gridSize.height, gridSize.width, tables.length],
  );
  const tableFontSize = Math.max(18, Math.min(54, Math.round(tableLayout.side / 5)));

  const wide = useWindowDimensions().width >= 640;
  const named = (table: TableItem) => !!table.name;
  const renderTable = (table: TableItem, placement?: ViewStyle, customLabel?: string, unit = 0) => {
    const meta = TABLE_STATUS[waiterTableStatus(table, viewerId)];
    const foreign = isForeignTable(table, viewerId);
    const selected = table.id === selectedTableId;
    const name = customLabel || tableLabel(table);
    const description = [name, meta.label, table.occupiedBy?.name].filter(Boolean).join(' · ');
    return (
      <FastPressable
        onPress={() => hall && onSelect(table, hall)}
        accessibilityRole="button"
        accessibilityLabel={description}
        accessibilityState={{ selected }}
        style={[
          styles.table,
          placement ?? { width: tableLayout.side, height: tableLayout.side },
          placement && styles.mapTable,
          foreign && !selected ? styles.tableForeign : null,
          selected ? placement ? styles.mapTableSelected : styles.tableSelected : null,
        ]}
      >
        {!selected ? (
          <View
            style={[
              styles.dot,
              !placement && tableLayout.side >= 150 && styles.dotRoomy,
              placement && styles.mapDot,
              { backgroundColor: meta.dot },
            ]}
          />
        ) : null}
        <Text
          style={[
            styles.tableNumber,
            // PWA: map labels clamp(15px, 5cqw, 30px); named cards text-sm leading-tight sm:text-base px-2.
            placement ? { fontSize: Math.min(30, Math.max(15, unit * 24 * 0.05)) }
              : named(table) ? { fontSize: wide ? 16 : 14, lineHeight: (wide ? 16 : 14) * 1.25, paddingHorizontal: 8 } : { fontSize: tableFontSize },
            placement && styles.mapNumber,
            foreign && !selected && { color: colors.danger },
            selected && { color: colors.white },
          ]}
          numberOfLines={placement ? 1 : 2}
        >
          {customLabel || table.name || table.number}
        </Text>
        {/* PWA: кем занят стол — на каждом столе, и в сетке, и на плане. */}
        {table.occupiedBy ? (
          <Text style={[styles.occupiedBy, foreign && { color: colors.danger }, selected && { color: colors.white }]} numberOfLines={1}>{table.occupiedBy.name}</Text>
        ) : null}
      </FastPressable>
    );
  };

  return (
    <View style={styles.root}>
      {/* Вкладки залов: a single hall needs no choice, only the action beside it (Доставка) stays. */}
      {halls.length > 1 || trailingAction ? <SheetScrollView ref={hallScroll} horizontal showsHorizontalScrollIndicator={false} style={styles.hallTabs}
        contentContainerStyle={styles.hallRow} accessibilityLabel="Залы" scrollEventThrottle={32}
        onLayout={(event) => { hallView.current.width = event.nativeEvent.layout.width; }}
        onScroll={(event) => { hallView.current.x = event.nativeEvent.contentOffset.x; }}
        onContentSizeChange={(width) => { hallView.current.content = width; }}>
        {/* The selected hall slides and can be dragged, like the order and radio channel tabs. */}
        {halls.length > 1 ? <SlidingTabs
          label="Залы"
          translate={false}
          items={halls.map((h) => ({ key: h.id, label: h.name }))}
          value={hall?.id ?? null}
          onChange={setHallId}
          pressed
          draggable
          pillStyle={styles.hallSlidePill}
          itemStyle={(active) => [styles.hallPill, styles.hallSlideItem, active && styles.hallSlideItemActive]}
          textStyle={(active) => [styles.hallText, active && styles.hallTextActive]}
          onActiveSlot={revealHall}
          edgeScroller={{ ref: hallScroll as unknown as EdgeScroller['ref'], view: hallView }}
        /> : null}
        {trailingAction}
      </SheetScrollView> : null}

      <View
        style={styles.tableList}
        onLayout={(event) => {
          const width = Math.floor(event.nativeEvent.layout.width);
          const height = Math.floor(event.nativeEvent.layout.height);
          setGridSize((current) => current.width === width && current.height === height ? current : { width, height });
        }}
      >
        {loading ? (
          <><SplashHold /><Loading /></>
        ) : (
          <SwipeSwitch onSwipe={swipeHall} enabled={halls.length > 1}>
          <SheetScrollView
            showsVerticalScrollIndicator={false}
            refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
            contentContainerStyle={styles.grid}
          >
            {showFloorPlan && hall ? (
              tables.length ? <FloorPlanCanvas placements={placements} fit fitHeight={fitScreen ? gridSize.height : 0} renderTable={(placement, style, unit) => {
                const table = tablesById.get(placement.tableId);
                return table ? <React.Fragment key={table.id}>{renderTable(table, style, placement.label?.trim(), unit)}</React.Fragment> : null;
              }} /> : <Text style={styles.empty} translate>В этом зале пока нет столов</Text>
            ) : <View style={[styles.tableGrid, { width: tableLayout.gridWidth, gap: tableLayout.gap }]}>
              {Array.from({ length: Math.ceil(tables.length / tableLayout.columns) }, (_, rowIndex) => {
                const start = rowIndex * tableLayout.columns;
                const row = tables.slice(start, start + tableLayout.columns);
                return (
                  <View key={row[0].id} style={[styles.tableRow, { columnGap: tableLayout.gap }]}>
                    {row.map((table) => <React.Fragment key={table.id}>{renderTable(table)}</React.Fragment>)}
                  </View>
                );
              })}
            </View>}
          </SheetScrollView>
          </SwipeSwitch>
        )}
      </View>

      {/* Легенда */}
      <SheetScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.legend} contentContainerStyle={styles.legendContent}>
        {LEGEND.map((s) => (
          <View key={s} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: TABLE_STATUS[s].dot }]} />
            <Text style={styles.legendText} translate>{TABLE_STATUS[s].label}</Text>
          </View>
        ))}
      </SheetScrollView>
    </View>
  );
}

/** PWA: «Доставка» — такая же пилюля-кнопка в конце строки залов (только телефон). */
export function HallRowButton({ title, disabled, onPress }: { title: string; disabled?: boolean; onPress: () => void }) {
  return (
    <FastPressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.hallPill, disabled && styles.disabled]}>
      <Text style={styles.hallText} translate>{title}</Text>
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  hallTabs: { flexGrow: 0, flexShrink: 0, marginBottom: spacing.lg },
  hallRow: { gap: spacing.sm },
  // PWA hall pills: py-2 + 20px line + 1px border = 38px.
  hallPill: {
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: waiterLayout.pillRadius,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hallPillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  hallSlideItem: { backgroundColor: 'transparent' },
  hallSlideItemActive: { borderColor: 'transparent' },
  hallSlidePill: { borderRadius: waiterLayout.pillRadius, backgroundColor: colors.primary },
  hallText: { fontSize: fontSize.tab, color: colors.textSecondary, fontWeight: '500' },
  hallTextActive: { color: colors.white },
  disabled: { opacity: 0.5 },
  tableList: { flex: 1, minHeight: 0 },
  grid: { flexGrow: 1 },
  tableGrid: { alignSelf: 'center' },
  tableRow: { flexDirection: 'row' },
  table: {
    borderRadius: waiterLayout.tableCardRadius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // PWA bg-primary/90 on white, mixed to an opaque colour: Android draws a raised view's shadow under its whole
  // area, so a see-through fill shows that shadow as a darker square inside the selected table.
  tableSelected: { backgroundColor: '#1A6BFF', borderColor: '#1A6BFF', ...softShadow },
  mapTable: { gap: 2, paddingHorizontal: 4, overflow: 'hidden' },
  // Another waiter's table: red, like the PWA's border-danger/40 bg-danger/5.
  tableForeign: { borderColor: 'rgba(239, 68, 68, 0.4)', backgroundColor: colors.dangerSoft },
  mapTableSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dot: { position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5 },
  dotRoomy: { right: 16, top: 16, width: 16, height: 16, borderRadius: 8 },
  mapDot: { right: '15%', top: '15%', width: 8, height: 8, borderRadius: 4 },
  tableNumber: { fontWeight: '500', color: colors.textPrimary, textAlign: 'center', paddingHorizontal: 4 },
  // PWA: only the map tile has px-1; the label itself adds no padding, so two-digit numbers fit narrow tiles.
  mapNumber: { fontWeight: '600', maxWidth: '100%', paddingHorizontal: 0 },
  occupiedBy: { maxWidth: '100%', paddingHorizontal: 4, fontSize: 10, opacity: 0.8, color: colors.textPrimary },
  empty: { padding: spacing.md, fontSize: fontSize.sm, color: colors.textMuted },
  legend: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexGrow: 0,
  },
  legendContent: { gap: spacing.md, paddingTop: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: colors.textMuted },
});
