import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { POS_STATUS_TONES, usePos } from '@/theme/pos';
import { TABLE_STATUS, TABLE_TONE, waiterTableStatus } from '@/theme/status';
import type { Hall } from '@/types';
import { floorPlanBounds, floorTableScale, hasWidePlan, layoutFloorTables, tableLabel, wideFloorTables, WIDE_COLUMNS, WIDE_ROWS } from '@/utils/floorPlan';
import { tileType } from './posModel';

/**
 * The hall on the till (PWA WaiterFloorPlan fill): the plan covers the whole area, columns by its width and rows by its
 * height. The register shows its own plan when one was drawn; otherwise the phone plan, stretched.
 */
export function PosFloorMap({ hall, selectedTableId, onSelect, viewerId }: {
  hall: Hall; selectedTableId: string | null; onSelect: (tableId: string) => void; viewerId: string | null;
}) {
  const c = usePos();
  const t = useT();
  const [area, setArea] = React.useState({ width: 0, height: 0 });
  const wide = hasWidePlan(hall.floorPlan);
  const placements = React.useMemo(() => {
    const phone = layoutFloorTables(hall.tables, hall.floorPlan);
    return wide ? wideFloorTables(phone) : phone;
  }, [hall.floorPlan, hall.tables, wide]);
  const bounds = floorPlanBounds(placements, true, wide ? WIDE_COLUMNS : undefined, wide ? WIDE_ROWS : undefined);
  const tables = new Map(hall.tables.map((table) => [table.id, table]));
  const height = Math.max(area.height, bounds.rows * 11);
  const across = area.width / bounds.columns;
  const down = height / bounds.rows;
  const plan = area.height > 0 ? <View style={{ height, width: area.width }}>
    {placements.map((placement) => {
      const table = tables.get(placement.tableId);
      if (!table) return null;
      const shown = waiterTableStatus(table, viewerId);
      const tone = TABLE_TONE[shown];
      const selected = table.id === selectedTableId;
      const fill = selected ? c.accent : tone ? POS_STATUS_TONES[tone] : c.tile;
      const ink = selected || tone ? c.onColor : c.ink;
      const scale = floorTableScale(placement, placements, bounds);
      const box = { width: placement.width * across, height: placement.height * down };
      const numberSize = tileType(15, 40, area.width, area.height * placement.height / bounds.rows, 0.03, 0.42);
      const name = placement.label?.trim() || table.name || String(table.number);
      return (
        <FastPressable key={table.id} onPress={() => onSelect(table.id)} accessibilityRole="button" accessibilityState={{ selected }}
          accessibilityLabel={[placement.label?.trim() || tableLabel(table, t('Стол')), t(TABLE_STATUS[shown].label), table.occupiedBy?.name].filter(Boolean).join(' · ')}
          style={[styles.table, {
            left: placement.x * across, top: placement.y * down, ...box, backgroundColor: fill,
            borderColor: selected || tone ? 'transparent' : c.hairline,
            borderRadius: placement.shape === 'round' ? 999 : 10, transform: [{ scale }],
          }]}>
          {!tone && !selected ? <View style={[styles.dot, { backgroundColor: TABLE_STATUS[shown].dot }]} /> : null}
          <Text numberOfLines={1} style={[styles.number, { color: ink, fontSize: numberSize, lineHeight: numberSize * 1.2 }]}>{name}</Text>
          {table.occupiedBy ? <Text numberOfLines={1} style={[styles.note, { color: ink,
            fontSize: tileType(10, 16, area.width, area.height * placement.height / bounds.rows, 0.012, 0.18) }]}>{table.occupiedBy.name}</Text> : null}
        </FastPressable>
      );
    })}
  </View> : null;
  return <View style={styles.area} onLayout={(event) => {
    const next = { width: Math.floor(event.nativeEvent.layout.width), height: Math.floor(event.nativeEvent.layout.height) };
    setArea((old) => old.width === next.width && old.height === next.height ? old : next);
  }}>{height > area.height ? <ScrollView showsVerticalScrollIndicator={false}>{plan}</ScrollView> : plan}</View>;
}

const styles = StyleSheet.create({
  area: { flex: 1, minHeight: 0, overflow: 'hidden' },
  table: { position: 'absolute', alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6, borderWidth: 1, overflow: 'hidden' },
  number: { fontWeight: '600', maxWidth: '100%', textAlign: 'center' },
  note: { maxWidth: '100%', opacity: 0.8 },
  dot: { position: 'absolute', right: 8, top: 8, width: 9, height: 9, borderRadius: 5 },
});
