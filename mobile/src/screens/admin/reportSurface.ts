import { useState } from 'react';
import { StyleSheet, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { colors, spacing } from '@/theme';
import { useRecordCards } from './RecordCards';

/**
 * PWA poster-workspace.css: a report or register is a borderless surface with rounded top corners, 8/16/20 px
 * inside the page; a page of plain cards has no borders either and keeps 16 px (20 on wide screens) at the sides.
 */
export const surfaceStyles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },
  surface: { minWidth: 0, backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  toolbar: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 16 },
  toolbarPhone: { padding: 12 },
  filter: { height: 36, borderRadius: 8, maxWidth: 240 },
  reset: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
  resetText: { fontSize: 14, color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  cell: { fontSize: 15, color: colors.textPrimary },
  foot: { backgroundColor: colors.background, borderBottomWidth: 0 },
  note: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, fontSize: 12, color: colors.textMuted },
  empty: { padding: spacing.xxl, textAlign: 'center', color: colors.textMuted, fontSize: 14 },
});

/**
 * The room a table has (the window less the page paddings and the tablet's menu), measured on the surface.
 * PWA lib/recordTables: a phone shows blocks only for a table that would have to be scrolled sideways.
 */
export function useTableRoom(tableWidth: number) {
  const { room, onLayout } = useRoom();
  const phone = useRecordCards();
  return { room, stretch: Math.max(0, room - tableWidth), cards: phone && tableWidth > room, onLayout };
}

/** The measured width of a block; until it is laid out, the window less the page paddings. */
export function useRoom() {
  const { width } = useWindowDimensions();
  const [measured, setMeasured] = useState<{ window: number; room: number } | null>(null);
  return {
    room: measured?.window === width ? measured.room : width - 32,
    onLayout: (event: LayoutChangeEvent) => {
      const next = Math.floor(event.nativeEvent.layout.width);
      if (next > 0 && (measured?.window !== width || measured.room !== next)) setMeasured({ window: width, room: next });
    },
  };
}
